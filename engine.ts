import { Chess, type Move } from "chess.js";
export type Score = {
  cloud?: string;
  played?: Score;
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
export function playedScore(m: Move, a: Score, b: Score) {
  if (a.line[0] === m.san) return a;
  return (
    [a.played, a.second].find(
      (x) => x && x.depth >= a.depth && x.line[0] === m.san,
    ) ?? b
  );
}
export function grade(m: Move, a: Score, b: Score) {
  const sign = m.color === "w" ? 1 : -1;
  const loss = sign * (chance(a.cp) - chance(playedScore(m, a, b).cp));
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

export function loss(m: Move, a: Score, b: Score) {
  return m.san === a.line[0]
    ? 0
    : Math.max(
        0,
        (m.color === "w" ? 1 : -1) *
          (chance(a.cp) - chance(playedScore(m, a, b).cp)),
      );
}
export function moveAccuracy(drop: number) {
  return 100 * Math.exp(-drop / 18);
}
// Combine typical errors with their severity, excluding positions with no choice.
export function accuracyOf(
  rows: readonly { accuracy: number; confidence: string }[],
) {
  let sum = 0,
    squares = 0,
    count = 0;
  for (const row of rows) {
    if (row.confidence === "Forced") continue;
    const error = 100 - row.accuracy;
    sum += error;
    squares += error * error;
    count++;
  }
  return count
    ? Math.max(0, 100 - (sum / count + Math.sqrt(squares / count)) / 2)
    : undefined;
}
