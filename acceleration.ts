import { Chess } from "chess.js";
import { get, update } from "idb-keyval";
import type { Score } from "./engine";
const key = location.pathname + ":rook:sf18-18.0.8:positions-v1";
type Entry = [string, Score];
export async function readPositions() {
  try {
    return new Map<string, Score>((await get<Entry[]>(key)) ?? []);
  } catch {
    return new Map<string, Score>();
  }
}
export async function remember(changes: Map<string, Score>) {
  if (!changes.size) return;
  try {
    await update<Entry[]>(key, (old) => {
      const all = new Map(old ?? []);
      for (const [k, x] of changes) {
        const prev = all.get(k);
        if (
          x.cloud ||
          x.depth < 12 ||
          (prev &&
            (prev.depth > x.depth ||
              (prev.depth === x.depth && prev.confirmed && !x.confirmed)))
        )
          continue;
        all.delete(k);
        all.set(k, x);
      }
      return Array.from(all).slice(-1200);
    });
  } catch {
    /* Quota and private mode must not prevent analysis. */
  }
}
let cooldown = 0;
export async function previewCloud(
  fens: string[],
  signal: AbortSignal,
  accept: (i: number, x: Score) => void,
) {
  if (!navigator.onLine || Date.now() < cooldown) return;
  // Sequential, bounded requests. No accounts, clocks, or game headers.
  for (const i of [2, 5, 9, 15, 23, 31, 39, 47]) {
    if (signal.aborted || i >= fens.length) return;
    const fen = fens[i],
      li = i <= 9;
    const c = new Chess(fen);
    if (c.isGameOver()) continue;
    try {
      const r = await fetch(
        (li
          ? "https://lichess.org/api/cloud-eval?fen="
          : "https://stockfish.online/api/s/v2.php?depth=14&fen=") +
          encodeURIComponent(fen),
        {
          signal: AbortSignal.any([signal, AbortSignal.timeout(2600)]),
          credentials: "omit",
          referrerPolicy: "no-referrer",
        },
      );
      if (li && r.status === 404) continue;
      if (!r.ok) {
        cooldown =
          Date.now() +
          Math.max(60, Number(r.headers.get("Retry-After")) || 60) * 1000;
        return;
      }
      const body = await r.json(),
        pv = li ? body.pvs?.[0] : body;
      if (!pv || (!li && !body.success)) continue;
      const depth = li ? body.depth : 14,
        cp = li
          ? pv.cp
          : typeof pv.evaluation === "number"
            ? Math.round(pv.evaluation * 100)
            : NaN;
      if (
        !Number.isInteger(depth) ||
        depth < 8 ||
        !Number.isFinite(cp) ||
        Math.abs(cp) >= 10000 ||
        pv.mate != null
      )
        continue;
      const line = String(li ? pv.moves : pv.continuation)
        .trim()
        .split(/\s+/)
        .slice(0, 12)
        .map((m) => c.move(m).san);
      if (!signal.aborted && line.length)
        accept(i, {
          depth,
          cp,
          line,
          requested: 8,
          cloud: li ? "Lichess" : "StockfishOnline",
        });
    } catch {
      if (!signal.aborted) cooldown = Date.now() + 60000;
      return;
    }
  }
}
