import { Chess, type Move, type Square } from "chess.js";
import {
  playedScore,
  accuracyOf,
  loss,
  moveAccuracy,
  grade,
  label,
  chance,
  type Score,
} from "./engine";
import { describe } from "./coach";
import { uncertain } from "./search";
import tsv from "./openings.tsv?raw";

export const defaults = {
  mode: "On demand",
  detail: "Standard",
  theme: "Dark",
  board: "Sage",
  size: 63,
  speed: 1550,
  bar: true,
  arrows: true,
  player: "",
  lichess: "",
  sync: false,
  cloudPreview: false,
};
export type Options = typeof defaults;
export const grades = [
  "Brilliant",
  "Great",
  "Best",
  "Excellent",
  "Good",
  "Book",
  "Inaccuracy",
  "Mistake",
  "Miss",
  "Blunder",
];
export type Note = {
  grade: string;
  text: string;
  reason: string;
  confidence: string;
  accuracy: number;
  phase: string;
  drop: number;
  theme: string;
  tricky?: boolean;
};
export type Game = {
  pgn: string;
  title: string;
  s: Score[];
  depth: number;
  site?: "Chess.com" | "Lichess";
  result?: string;
  queued?: string;
  arrival?: "new" | "later";
  id?: string;
  at?: number;
  star?: boolean;
  marks?: number[];
  lines?: { root: number; san: string[] }[];
  notes?: Note[];
  book?: string;
  date?: string;
  startedUTC?: string;
  players?: string[];
  speed?: string;
  engine?: string;
  checked?: boolean;
  attempts?: Record<number, { wins: number; tries: number; due: number }>;
  accuracy?: number[];
  updated?: number;
};
const openings = new Map<string, string>(),
  prefixes = new Set<string>();
for (const row of tsv.trim().split(/\r?\n/)) {
  const [eco, name, pgn] = row.split("\t");
  if (!pgn) continue;
  const path = pgn
    .replace(/\d+\.+\s*/g, "")
    .trim()
    .split(/\s+/);
  openings.set(path.join(" "), eco + " · " + name);
  for (let n = 1; n <= path.length; n++)
    prefixes.add(path.slice(0, n).join(" "));
}
export function opening(moves: Move[]) {
  let count = 0,
    name = "",
    line = "";
  if (moves[0].before === new Chess().fen())
    for (const m of moves) {
      line += (count ? " " : "") + m.san;
      if (!prefixes.has(line)) break;
      count++;
      name = openings.get(line) || name;
    }
  return { name, count };
}
const cost = { q: 9, r: 5, b: 3, n: 3, p: 1, k: 0 };
export function material(fen: string) {
  return new Chess(fen)
    .board()
    .flat()
    .reduce(
      (n, p) => (p ? n + (p.color === "w" ? 1 : -1) * cost[p.type] : n),
      0,
    );
}
function geometry(m: Move) {
  const before = new Chess(m.before),
    c = new Chess(m.after),
    pieces = c
      .board()
      .flat()
      .filter((p) => !!p);
  if (before.moves().length === 1) return "This was the only legal move.";
  if (m.san.endsWith("#")) return "";
  for (const p of pieces) {
    if (p.color === m.color || p.type === "p") continue;
    for (const from of c.attackers(p.square, m.color)) {
      if (
        from !== m.to &&
        before.get(from)?.type === c.get(from)?.type &&
        !before.attackers(p.square, m.color).includes(from) &&
        before.get(p.square)?.color === p.color
      )
        return (
          "Moving off " +
          m.from +
          " uncovers an attack from " +
          from +
          " on " +
          p.square +
          "."
        );
    }
  }
  if ("brq".includes(m.promotion || m.piece)) {
    for (const p of pieces) {
      if (p.color === m.color || !c.attackers(p.square, m.color).includes(m.to))
        continue;
      const dx = Math.sign(p.square.charCodeAt(0) - m.to.charCodeAt(0)),
        dy = Math.sign(+p.square[1] - +m.to[1]);
      for (
        let f = p.square.charCodeAt(0) + dx, r = +p.square[1] + dy;
        f >= 97 && f <= 104 && r >= 1 && r <= 8;
        f += dx, r += dy
      ) {
        const square = (String.fromCharCode(f) + r) as Square,
          q = c.get(square);
        if (!q) continue;
        if (q.color === p.color) {
          if (q.type === "k")
            return (
              "The piece on " +
              p.square +
              " is pinned to its king on " +
              square +
              "."
            );
          if (p.type === "k" && cost[q.type] >= 3)
            return (
              "The check lines up a skewer against " +
              square +
              " behind the king."
            );
        }
        break;
      }
    }
  }
  if (m.piece === "p" && !m.promotion) {
    const pawns = pieces.filter((x) => x.type === "p");
    if (
      pawns.some(
        (x) =>
          x.color === m.color && x.square !== m.to && x.square[0] === m.to[0],
      )
    )
      return "This leaves doubled pawns on the " + m.to[0] + "-file.";
    if (
      !pawns.some(
        (x) =>
          x.color !== m.color &&
          Math.abs(x.square.charCodeAt(0) - m.to.charCodeAt(0)) <= 1 &&
          (+x.square[1] - +m.to[1]) * (m.color === "w" ? 1 : -1) > 0,
      )
    )
      return (
        "The pawn on " +
        m.to +
        " is passed. No enemy pawn ahead can block it or capture it from an adjacent file."
      );
  }
  return "";
}
const memo = new WeakMap<
  Score,
  { a: Score; prev?: Score; m: Move; entry: Note }
>();
export function assess(
  moves: Move[],
  s: Score[],
  j: number,
  book: number,
): Note {
  const m = moves[j],
    a = s[j],
    b = s[j + 1],
    prev = s[j - 1],
    hit = memo.get(b);
  if (hit && hit.m === m && hit.a === a && hit.prev === prev) return hit.entry;
  const sign = m.color === "w" ? 1 : -1,
    best = a.line[0] === m.san;
  const drop = loss(m, a, b);
  const gap = a.second ? sign * (chance(a.cp) - chance(a.second.cp)) : 0;
  const diff =
    prev && moves[j - 1].san !== prev.line[0]
      ? sign * (chance(a.cp) - chance(prev.cp))
      : 0;
  let g = grade(m, a, b);
  const board = new Chess(m.before),
    after = new Chess(m.after),
    forced = board.moves().length === 1;
  const reply = b.line[0] ? after.move(b.line[0]) : undefined;
  const serious =
    a.confirmed && a.second && a.depth >= 12 && gap >= 6 && !forced;
  if (g === "Brilliant") {
    const accepted = reply?.to === m.to && reply.captured === m.piece;
    const recapture = b.line[1] ? after.move(b.line[1]) : undefined;
    const retained = sign * (material(after.fen()) - material(m.before)) <= -2;
    if (
      !serious ||
      !accepted ||
      (!retained && !m.san.endsWith("+")) ||
      (!retained && recapture?.to === m.to) ||
      !b.line.length
    )
      g = "Best";
  }
  if (j < book && drop < 5 && !m.san.endsWith("#")) g = "Book";
  else if (
    g === "Best" &&
    serious &&
    gap >= 10 &&
    sign * b.cp >= -60 &&
    sign * a.cp < 500 &&
    !m.san.endsWith("#")
  )
    g = "Great";
  else if (
    !best &&
    a.confirmed &&
    diff >= 10 &&
    sign * a.cp >= 170 &&
    sign * b.cp < 70 &&
    drop >= 10
  )
    g = "Miss";
  const end =
    m.before
      .split(" ")[0]
      .toLowerCase()
      .split("")
      .reduce(
        (v, t) =>
          v + (t === "q" ? 9 : t === "r" ? 5 : "bn".includes(t) ? 3 : 0),
        0,
      ) <= 26;
  const phase = end ? "Endgame" : j < 20 ? "Opening" : "Middlegame";
  const text = describe(m);
  let reason = geometry(m);
  if (
    reply?.captured &&
    reply.to === m.to &&
    !new Chess(m.after).isAttacked(m.to, m.color)
  )
    reason +=
      " The piece on " + m.to + " is undefended and can be taken immediately.";
  if (g === "Brilliant")
    reason +=
      " Stockfish accepts the sacrifice in its main line, but the compensation keeps the position playable.";
  if (g === "Great")
    reason +=
      " The second line gives up about " +
      Math.round(gap) +
      " percentage points of winning chances.";
  if (drop >= 5)
    reason +=
      " Estimated chances fall from " +
      Math.round(chance(sign * a.cp)) +
      "% to " +
      Math.round(chance(sign * playedScore(m, a, b).cp)) +
      "%.";
  const theme = /fork/i.test(text)
    ? "Fork"
    : /pinned|skewer/.test(reason)
      ? "Line tactics"
      : /undefended/.test(reason)
        ? "Loose pieces"
        : /pawns|passed/.test(reason)
          ? "Pawn structure"
          : b.mate != null
            ? "Mate"
            : sign * a.cp < 0
              ? "Defense"
              : phase;
  if (
    a.mate != null &&
    a.mate * sign > 0 &&
    (b.mate == null || b.mate * sign < 0) &&
    !best
  )
    reason +=
      " The engine found a forced mate before this move, but no longer sees it in this line.";
  const confidence = forced
    ? "Forced"
    : uncertain(m, a, b) && !a.confirmed
      ? "Provisional"
      : a.confirmed
        ? "Checked"
        : "Standard";
  const tricky = !!(
    drop < 2 &&
    g !== "Book" &&
    b.confirmed &&
    b.second &&
    b.depth >= 12 &&
    b.mate == null &&
    Math.abs(b.cp) < 350 &&
    -sign * (chance(b.cp) - chance(b.second.cp)) >= 15 &&
    new Chess(m.after).moves().length > 1
  );
  if (tricky)
    reason +=
      " Only one reply holds the evaluation in the top two engine lines. The runner-up gives up at least 15 estimated percentage points.";
  const entry = {
    grade: g,
    tricky,
    text,
    reason: reason.trim(),
    confidence,
    accuracy: moveAccuracy(drop),
    phase,
    drop,
    theme,
  };
  memo.set(b, { a, prev, m, entry });
  return entry;
}
export function playedAt(g: {
  pgn: string;
  date?: string;
  startedUTC?: string;
}) {
  const get = (key: string) =>
    g.pgn.match(new RegExp("^\\[" + key + ' "([^"]+)"\\]', "mi"))?.[1];
  const date =
    g.startedUTC?.slice(0, 10) || get("UTCDate") || g.date || get("Date") || "";
  const time =
    g.startedUTC?.slice(11) ||
    get("UTCTime") ||
    (/^(UTC|GMT)$/i.test(get("Timezone") || "") ? get("StartTime") : undefined);
  if (!time || !/^\d{2}:\d{2}:\d{2}$/.test(time))
    return { text: date, sort: date };
  const stamp = new Date(date.replaceAll(".", "-") + "T" + time + "Z");
  if (!Number.isFinite(+stamp)) return { text: date, sort: date };
  const local =
    stamp.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }) +
    " · " +
    stamp.toLocaleTimeString(undefined, {
      hourCycle: "h23",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }) +
    " local";
  return { text: local, sort: date + " " + time };
}
export function sourceId(pgn: string) {
  const chess = pgn.match(
    /\[Link "https:\/\/(?:www\.)?chess\.com\/game\/(live|daily)\/([a-z0-9-]+)(?=["/?#])/i,
  );
  const li = pgn.match(/\[Site "https:\/\/lichess\.org\/([a-zA-Z0-9]{8})/i);
  return chess
    ? "chess:" + chess[1] + ":" + chess[2]
    : li
      ? "lichess:" + li[1]
      : undefined;
}
export function identify(pgn: string) {
  const c = new Chess();
  c.loadPgn(pgn.trim());
  const moves = c.history({ verbose: true }),
    h = c.getHeaders();
  if (!moves.length) throw Error("No moves");
  const players = [h.White || "White", h.Black || "Black"];
  const date = h.UTCDate || h.Date || "";
  return {
    moves,
    players,
    date,
    id:
      sourceId(pgn) ??
      JSON.stringify([
        players.map((x) => x.toLowerCase()),
        date,
        moves[0].before,
        moves.map((m) => m.lan),
      ]),
  };
}
export function enrich(g: Game, moves: Move[], book = opening(moves)) {
  const notes = g.s.slice(1).map((_, j) => assess(moves, g.s, j, book.count));
  const accuracy = ["w", "b"].map((color) => {
    const group = notes.filter((_, j) => moves[j].color === color);
    return accuracyOf(group) ?? -1;
  });
  return { ...g, notes, accuracy, book: book.name };
}
export function restore(data: unknown): Game[] {
  if (!Array.isArray(data) || !data.length)
    throw Error("Select a Rook JSON backup.");
  return data.map((g: Game) => {
    const { moves, id, players, date } = identify(g.pgn);
    if (!Array.isArray(g.s) || g.s.length > moves.length + 1)
      throw Error("Invalid score list");
    g.s.forEach((x, j) => {
      for (const score of [x, ...(x.second ? [x.second] : [])]) {
        if (
          !Number.isFinite(score.cp) ||
          !Number.isFinite(score.depth) ||
          !Array.isArray(score.line)
        )
          throw Error("Invalid score");
        const c = new Chess(moves[j]?.before || moves.at(-1)!.after);
        for (const san of score.line) c.move(san);
      }
    });
    for (const line of g.lines || []) {
      const c = new Chess(moves[line.root - 1]?.after || moves[0].before);
      for (const san of line.san) c.move(san);
    }
    return enrich(
      {
        ...g,
        queued: undefined,
        arrival: undefined,
        id,
        players,
        date,
        at: Math.min(moves.length, Math.max(0, Number(g.at) || 0)),
        title: players.join(" vs "),
        speed: String(g.speed || ""),
        checked: g.s.length === moves.length + 1 && !!g.checked,
      },
      moves,
    );
  });
}
export function download(file: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export function annotate(g: Game) {
  const c = new Chess();
  c.loadPgn(g.pgn);
  const moves = c.history({ verbose: true });
  const head = c.pgn().split(/\r?\n\r?\n/)[0];
  function variation(root: number, sans: string[]) {
    const pos = new Chess(moves[root]?.before || moves.at(-1)!.after);
    return (
      "(" +
      sans
        .map((san, k) => {
          const n = pos.moveNumber(),
            prefix = pos.turn() === "w" ? n + ". " : k === 0 ? n + "... " : "";
          return prefix + pos.move(san).san;
        })
        .join(" ") +
      ")"
    );
  }
  return (
    head +
    "\n\n" +
    moves
      .map((m, j) => {
        const n = m.before.split(" ")[5],
          note = g.notes?.[j],
          s = g.s[j + 1],
          a = g.s[j];
        const branches = (g.lines || [])
          .filter((x) => x.root === j)
          .map((x) => variation(j, x.san));
        if (a?.line[0] && a.line[0] !== m.san)
          branches.unshift(variation(j, a.line));
        return (
          (m.color === "w" ? n + ". " : !j ? n + "... " : "") +
          m.san +
          (note
            ? " {[%eval " +
              (s.mate != null ? "#" + s.mate : label(s)) +
              "] " +
              note.grade +
              ". " +
              note.text +
              " " +
              note.reason +
              "}"
            : "") +
          " " +
          branches.join(" ")
        );
      })
      .join(" ") +
    " " +
    (c.getHeaders().Result || "*")
  );
}

export function missingStarts(
  games: Game[],
  archive: { url?: string; pgn: string }[],
) {
  const updates = new Map<string, string>();
  for (const game of games) {
    if (!game.id || !game.date || playedAt(game).sort.includes(" ")) continue;
    const matches = archive.filter(
      (x) =>
        x.pgn &&
        x.pgn.includes(game.date!) &&
        game.players?.every((n) =>
          x.pgn.toLowerCase().includes('"' + n.toLowerCase() + '"'),
        ),
    );
    const exact = matches.filter(
      (x) =>
        sourceId(x.pgn) === game.id ||
        (x.url && sourceId('[Link "' + x.url + '"]') === game.id),
    );
    const same = exact.length
      ? exact
      : matches.filter((x) => {
          try {
            const a = identify(x.pgn),
              b = identify(game.pgn);
            return (
              a.players.join("|").toLowerCase() ===
                b.players.join("|").toLowerCase() &&
              a.moves[0].before === b.moves[0].before &&
              a.moves.map((m) => m.lan).join(" ") ===
                b.moves.map((m) => m.lan).join(" ")
            );
          } catch {
            return false;
          }
        });
    if (same.length === 1) {
      const start = playedAt(same[0]).sort;
      if (start.includes(" ")) updates.set(game.id, start);
    }
  }
  return updates;
}
