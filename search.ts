import { previewCloud, readPositions, remember } from "./acceleration";
import { Chess, type Move } from "chess.js";
import { chance, type Score } from "./engine";
export const version = "Stockfish 18 · 18.0.8";
export function uncertain(m: Move, a: Score, b: Score) {
  const side = m.color === "w" ? 1 : -1;
  const diff = side * (chance(a.cp) - chance(b.cp));
  if (a.line[0] === m.san) {
    if (
      m.san.endsWith("#") ||
      m.promotion ||
      m.piece === "p" ||
      m.piece === "k"
    )
      return false;
    return (
      new Chess(m.after).isAttacked(m.to, m.color === "w" ? "b" : "w") &&
      side * b.cp >= -50
    );
  }
  return diff >= 10 || [5, 10, 20].some((x) => Math.abs(diff - x) < 0.7);
}
export function createEngine(single = false) {
  let pool: Worker | undefined,
    threads = 0,
    idle = 0;
  const cache = new Map<string, Score>();
  function release(w: Worker) {
    w.terminate();
    if (pool === w) pool = undefined;
  }
  let warm: AbortController | undefined;
  function prepare() {
    if (pool || warm) return;
    const controller = (warm = new AbortController());
    void search([], 0, controller.signal, () => {}, [], undefined, false, false)
      .catch(() => {})
      .finally(() => {
        if (warm === controller) warm = undefined;
      });
  }
  async function search(
    moves: Move[],
    depth: number,
    signal: AbortSignal,
    update: (
      scores: Score[],
      n: number,
      stage: string,
      active?: number,
    ) => void,
    previous: Score[] = [],
    only?: number,
    force = false,
    verify = true,
    cloudPreview = false,
  ) {
    const scores = previous.slice();
    const max =
      !single && crossOriginIsolated && typeof SharedArrayBuffer !== "undefined"
        ? Math.min(4, Math.max(1, navigator.hardwareConcurrency - 1))
        : 1;
    if (moves.length && warm) {
      warm.abort();
      warm = undefined;
      if (pool) release(pool);
    }
    const initial = moves[0]?.before ?? new Chess().fen();
    const uci = moves.map((x) => x.lan);
    const pos = new Chess(initial);
    let suffix = initial.split(" ").slice(0, 5).join(" ");
    const positions = Array.from({ length: moves.length + 1 }, (_, i) => {
      if (i) {
        const m = moves[i - 1];
        pos.move(m.san);
        suffix = m.captured || m.piece === "p" ? "" : suffix + m.lan;
      }
      const fen = pos.fen();
      return {
        fen,
        key: fen.split(" ").slice(0, 5).join(" ") + ":" + suffix,
        terminal: pos.isGameOver(),
        mate: pos.isCheckmate(),
        sign: pos.turn() === "w" ? 1 : -1,
      };
    });

    const incoming = new Map<number, Score>(),
      writes = new Map<string, Score>();
    const network = new AbortController();
    if (cloudPreview && !verify && moves.length && only === undefined && !force)
      void previewCloud(
        positions.map((p) => p.fen),
        AbortSignal.any([signal, network.signal]),
        (i, x) => incoming.set(i, x),
      );
    const disk =
      moves.length && !force && only === undefined
        ? await readPositions()
        : new Map<string, Score>();
    if (signal.aborted) {
      network.abort();
      throw Error("Cancelled");
    }
    const planned = new Set<number>();
    if (verify && depth >= 14 && previous.length === positions.length && !force)
      moves.forEach((m, i) => {
        const a = previous[i],
          b = previous[i + 1];
        if (
          !a.cloud &&
          !b.cloud &&
          a.depth < depth &&
          uncertain(m, a, b) &&
          Math.abs(chance(a.cp) - chance(b.cp)) >= 10
        )
          planned.add(i);
      });
    async function run(n: number) {
      clearTimeout(idle);
      if (pool && threads !== n) release(pool);
      const fresh = !pool;
      const w = (pool ??= new Worker(
        "./stockfish-18" + (n === 1 ? "-single" : "") + ".js",
      ));
      threads = n;
      const send = (cmd: string) => w.postMessage(cmd);
      async function command(list: string[], end: string) {
        return new Promise<string[]>((resolve, reject) => {
          const info: string[] = [];
          const finish = (ok: boolean) => {
            clearTimeout(timer);
            signal.removeEventListener("abort", cancel);
            w.onmessage = null;
            w.onerror = null;
            ok
              ? resolve(info)
              : reject(
                  Error(
                    "Engine interrupted. Resume from the saved checkpoint.",
                  ),
                );
          };
          const cancel = () => finish(false);
          const timer = setTimeout(cancel, 300000);
          if (signal.aborted) return cancel();
          signal.addEventListener("abort", cancel, { once: true });
          w.onerror = cancel;
          w.onmessage = (e) => {
            const l = String(e.data);
            if (l.startsWith(end)) finish(true);
            else if (l.includes(" pv ")) info.push(l);
          };
          list.forEach(send);
        });
      }
      try {
        update([...scores], n, "Preparing");
        if (fresh) {
          await command(["uci"], "uciok");
          await command(
            [
              ...(n > 1 ? ["setoption name Threads value " + n] : []),
              "setoption name Hash value " + (n > 1 ? 64 : 16),
              "isready",
            ],
            "readyok",
          );
        }
        if (!moves.length) {
          idle = window.setTimeout(() => release(w), 180000);
          return;
        }
        let multi = 1;
        async function evaluate(
          i: number,
          target: number,
          pv: number,
          ignore = false,
          restricted?: Move,
        ) {
          const p = positions[i];
          const old = scores[i];
          const candidateKey = p.key + ":move:" + restricted?.lan;
          if (restricted && !force) {
            const saved = disk.get(candidateKey);
            if (
              saved &&
              saved.depth >= target &&
              saved.line[0] === restricted.san
            ) {
              scores[i] = { ...old, played: saved };
              return;
            }
          }
          const cached = [
            cache.get(p.key),
            disk.get(p.key),
            ...(verify ? [] : [incoming.get(i)]),
          ]
            .filter((x): x is Score => !!x)
            .sort((a, b) => b.depth - a.depth)[0];
          const enough = (x?: Score) =>
            x &&
            (!verify || !x.cloud) &&
            (x.depth >= target ||
              (x.mate != null && (x.requested ?? 0) >= target)) &&
            (pv === 1 || x.confirmed);
          if (!ignore && enough(old)) return;
          if (!ignore && cached && enough(cached)) {
            scores[i] = cached;
            return;
          }
          let next: Score;
          if (p.terminal)
            next = {
              depth: target,
              cp: p.mate ? -p.sign * 10000 : 0,
              mate: p.mate ? 0 : undefined,
              line: [],
              confirmed: true,
              requested: target,
            };
          else {
            if (pv !== multi) {
              send("setoption name MultiPV value " + pv);
              multi = pv;
            }
            const lines = await command(
              [
                "position fen " +
                  initial +
                  (i ? " moves " + uci.slice(0, i).join(" ") : ""),
                "go depth " +
                  target +
                  (restricted ? " searchmoves " + restricted.lan : ""),
              ],
              "bestmove",
            );
            function parse(k: number): Score | undefined {
              const line = lines
                .slice()
                .reverse()
                .find(
                  (l) =>
                    l.includes(" multipv " + k + " ") &&
                    !/upperbound|lowerbound/.test(l),
                );
              const hit = line?.match(
                /depth (\d+).* score (cp|mate) (-?\d+).* pv (.+)/,
              );
              if (!hit) return;
              const v = p.sign * Number(hit[3]),
                mate = hit[2] === "mate" ? v : undefined,
                c = new Chess(p.fen);
              return {
                cp: mate ? Math.sign(v) * 10000 : v,
                mate,
                depth: +hit[1],
                requested: target,
                nodes: Number(line?.match(/ nodes (\d+)/)?.[1] || 0),
                line: hit[4]
                  .trim()
                  .split(/\s+/)
                  .slice(0, 12)
                  .map((s) => c.move(s).san),
              };
            }
            const first = parse(1);
            if (!first) throw Error("Stockfish returned no legal line.");
            next = first;
            if (pv > 1) {
              next.second = parse(2);
              next.confirmed =
                (!!next.second && next.second.depth >= next.depth) ||
                new Chess(p.fen).moves().length === 1;
            }
          }
          if (restricted) {
            if (next.line[0] !== restricted.san)
              throw Error("Unexpected candidate move");
            if (!single) writes.set(candidateKey, next);
            scores[i] = { ...scores[i], played: next };
            return;
          }
          scores[i] = next;
          if (next.depth >= 12 && !single) writes.set(p.key, next);
          cache.set(p.key, next);
          if (cache.size > 1800) cache.delete(cache.keys().next().value!);
        }
        if (only === -1) {
          await evaluate(moves.length, depth, 1);
          const j = moves.length - 1;
          await evaluate(j, depth, 2);
          const a = scores[j],
            m = moves[j];
          if (
            depth >= 14 &&
            a.mate == null &&
            a.line[0] !== m.san &&
            a.second?.line[0] !== m.san &&
            !positions[j + 1].terminal &&
            uncertain(m, a, scores[j + 1])
          )
            await evaluate(j, a.depth, 1, true, m);
        } else if (only !== undefined) {
          update(scores, n, "Deepening", only);
          await evaluate(
            only,
            Math.max(depth, scores[only]?.requested || 0),
            2,
            true,
          );
          update([...scores], n, "Position");
        } else {
          for (let i = 0; i < positions.length; i++) {
            if (signal.aborted) throw Error();
            const old = scores[i];
            update(
              scores,
              n,
              "Position " + (i + 1) + "/" + positions.length,
              i,
            );
            await evaluate(
              i,
              Math.max(
                depth,
                old?.cloud ? 0 : (old?.requested ?? old?.depth ?? 0),
                planned.has(i) ? depth + 2 : 0,
              ),
              old?.confirmed || planned.has(i) ? 2 : 1,
              force,
            );
            if (scores[i] !== old)
              update(
                [...scores],
                n,
                "Position " + (i + 1) + "/" + positions.length,
              );
          }
          if (verify) {
            const candidates = moves
              .map((m, j) => (uncertain(m, scores[j], scores[j + 1]) ? j : -1))
              .filter((j) => j >= 0);
            for (const [idx, j] of candidates.entries()) {
              if (signal.aborted) throw Error();
              const target = Math.max(12, depth + 2);
              const stage = "Checking " + (idx + 1) + "/" + candidates.length;
              update(scores, n, stage, j + 1);
              await evaluate(
                j,
                Math.max(target, scores[j].requested ?? scores[j].depth),
                2,
              );
              await evaluate(
                j + 1,
                Math.max(
                  target,
                  scores[j + 1].requested ?? scores[j + 1].depth,
                ),
                1,
              );
              const root = scores[j],
                m = moves[j];
              if (
                depth >= 14 &&
                root.line[0] !== m.san &&
                root.second?.line[0] !== m.san &&
                root.played?.line[0] !== m.san &&
                root.mate == null &&
                !positions[j + 1].terminal
              ) {
                await evaluate(j, root.depth, 1, true, m);
              }
              update([...scores], n, stage);
            }
          }
        }
        if (multi !== 1) send("setoption name MultiPV value 1");
        idle = window.setTimeout(() => release(w), 90000);
      } catch (e) {
        release(w);
        throw e;
      }
    }
    try {
      await run(max);
    } catch (e) {
      if (signal.aborted || max === 1) throw e;
      await run(1);
    } finally {
      network.abort();
      if (writes.size) await remember(writes);
    }
    return scores;
  }

  return { prepare, search };
}
export const { prepare, search } = createEngine();
