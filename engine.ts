import { Chess, type Move } from "chess.js";
export type Score = {
  requested?: number;
  confirmed?: boolean;
  second?: Score;
  nodes?: number;
  cp: number;
  line: string[];
  mate?: number;
  depth: number;
};
export const chance = (cp: number) => 100 / (1 + Math.exp(-cp / 280));
export const label = (s: Score) =>
  s.mate != null
    ? (s.mate < 0 ? "−" : "") + "M" + Math.abs(s.mate)
    : (s.cp > 0 ? "+" : "") + (s.cp / 100).toFixed(2);
export function grade(m: Move, a: Score, b: Score) {
  const sign = m.color === "w" ? 1 : -1;
  const loss = sign * (chance(a.cp) - chance(b.cp));
  const best = m.san === a.line[0];
  const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const board = new Chess(m.after);
  const offer = board
    .moves({ verbose: true })
    .find(
      (x) =>
        x.to === m.to &&
        x.captured &&
        value[x.captured] - (m.captured ? value[m.captured] : 0) >= 2 &&
        value[x.piece] < value[m.piece],
    );
  const brilliant =
    best &&
    offer &&
    a.depth >= 14 &&
    sign * b.cp >= -30 &&
    sign * a.cp < 400 &&
    loss < 3 &&
    !m.promotion &&
    new Chess(m.before).moves().length > 1;
  return brilliant
    ? "Brilliant"
    : best
      ? "Best"
      : loss < 2
        ? "Excellent"
        : loss < 5
          ? "Good"
          : loss < 10
            ? "Inaccuracy"
            : loss < 20
              ? "Mistake"
              : "Blunder";
}
export async function analyze(
  moves: Move[],
  depth: number,
  signal: AbortSignal,
  update: (s: Score[], n: number) => void,
) {
  const threads =
    crossOriginIsolated && typeof SharedArrayBuffer !== "undefined"
      ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1))
      : 1;
  const results: Score[] = [];
  async function run(n: number) {
    const worker = new Worker(
      "./stockfish-18" + (n === 1 ? "-single" : "") + ".js",
    );
    function command(commands: string[], end: string) {
      return new Promise<string[]>((resolve, reject) => {
        const lines: string[] = [];
        function done(ok: boolean) {
          clearTimeout(timer);
          signal.removeEventListener("abort", cancel);
          if (ok) resolve(lines);
          else
            reject(
              Error(
                "Engine unavailable. Check the connection or try a lower depth.",
              ),
            );
        }
        const cancel = () => done(false);
        const timer = setTimeout(cancel, 180000);
        signal.addEventListener("abort", cancel);
        worker.onerror = cancel;
        worker.onmessage = (e) => {
          const line = String(e.data);
          if (line.startsWith(end)) done(true);
          else if (line.includes(" pv ")) lines.push(line);
        };
        commands.forEach((c) => worker.postMessage(c));
      });
    }
    try {
      update([...results], n);
      await command(["uci"], "uciok");
      await command(
        [...(n > 1 ? ["setoption name Threads value " + n] : []), "isready"],
        "readyok",
      );
      const pos = new Chess(moves[0].before);
      const history: string[] = [];
      for (let i = 0; i <= moves.length; i++) {
        if (i) {
          pos.move(moves[i - 1].san);
          history.push(moves[i - 1].lan);
        }
        if (i < results.length) continue;
        const sign = pos.turn() === "w" ? 1 : -1;
        if (pos.isGameOver())
          results.push(
            pos.isCheckmate()
              ? { cp: -sign * 10000, mate: 0, line: [], depth }
              : { cp: 0, line: [], depth },
          );
        else {
          const lines = await command(
            [
              "position fen " +
                moves[0].before +
                (i ? " moves " + history.join(" ") : ""),
              "go depth " + depth,
            ],
            "bestmove",
          );
          const last = lines.at(-1) || "";
          const match = last.match(/score (cp|mate) (-?\d+)/);
          if (!match) throw Error("No evaluation returned");
          const v = sign * Number(match[2]);
          const mate = match[1] === "mate" ? v : undefined;
          const copy = new Chess(pos.fen());
          const line = last
            .split(" pv ")[1]
            .trim()
            .split(" ")
            .slice(0, 8)
            .map((x) => copy.move(x).san);
          results.push({
            cp: mate ? Math.sign(v) * 10000 : v,
            mate,
            line,
            depth: Number(last.match(/depth (\d+)/)?.[1]),
          });
        }
        update([...results], n);
      }
    } finally {
      worker.terminate();
    }
  }
  try {
    await run(threads);
  } catch (e) {
    if (signal.aborted || threads === 1) throw e;
    await run(1);
  }
}
