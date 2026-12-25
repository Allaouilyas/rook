import { Chess, type Move, type Square } from "chess.js";
import { useEffect, useRef, useState } from "react";
import { Chessground } from "@lichess-org/chessground";
import type { Dests } from "@lichess-org/chessground/types";
import { chance, label, type Score } from "./engine";

const names = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};
const side = (m: Move) => (m.color === "w" ? "White" : "Black");
const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export function describe(m: Move) {
  const c = new Chess(m.after),
    piece = names[m.promotion || m.piece];
  if (c.isCheckmate())
    return (
      "Checkmate. " +
      side(m) +
      " leaves the king with no legal escape, capture or block."
    );
  if (c.isStalemate())
    return "Stalemate. The opponent has no legal move and is not in check.";
  if (m.san.startsWith("O-O"))
    return (
      "Castling brings the king to " +
      m.to +
      " and the rook to " +
      (m.to[0] === "g" ? "f" : "d") +
      m.to[1] +
      "."
    );
  const targets = c
    .board()
    .flat()
    .filter(
      (p) =>
        p &&
        p.color !== m.color &&
        p.type !== "p" &&
        c.attackers(p.square, m.color).includes(m.to),
    )
    .map((p) => p!)
    .sort((a, b) => value[b.type] - value[a.type]);
  const facts: string[] = [];
  if (m.captured)
    facts.push(
      "takes the " + names[m.captured] + (m.isEnPassant() ? " en passant" : ""),
    );
  if (m.promotion) facts.push("promotes to a " + piece);
  if (targets.length > 1)
    facts.push(
      "forks the " +
        targets
          .slice(0, 2)
          .map((p) => names[p.type] + " on " + p.square)
          .join(" and the "),
    );
  else if (c.inCheck())
    facts.push(
      "gives check" +
        (c.moves().length === 1 ? ", forcing " + c.moves()[0] : ""),
    );
  else if (targets.length)
    facts.push(
      "attacks the " + names[targets[0].type] + " on " + targets[0].square,
    );
  if (!facts.length) {
    const center = (["d4", "e4", "d5", "e5"] as Square[]).filter((s) =>
      c.attackers(s, m.color).includes(m.to),
    );
    const defended = c
      .board()
      .flat()
      .find(
        (p) =>
          p &&
          p.color === m.color &&
          p.type !== "k" &&
          c.isAttacked(p.square, c.turn()) &&
          c.attackers(p.square, m.color).includes(m.to),
      );
    if (defended)
      facts.push(
        "defends the attacked " +
          names[defended.type] +
          " on " +
          defended.square,
      );
    else if (center.length)
      facts.push("controls " + center.join(" and ") + " from " + m.to);
    else if (["d4", "e4", "d5", "e5"].includes(m.to))
      facts.push("occupies the center on " + m.to);
    else if (
      new Chess(m.before).isAttacked(m.from, c.turn()) &&
      !c.isAttacked(m.to, c.turn())
    )
      facts.push("moves the " + piece + " out of attack on " + m.from);
    else if (
      "nb".includes(m.piece) &&
      m.from[1] === (m.color === "w" ? "1" : "8")
    )
      facts.push("develops the " + piece + " off its home rank");
    else if (
      "rq".includes(piece[0]) &&
      !c
        .board()
        .flat()
        .some((p) => p?.type === "p" && p.square[0] === m.to[0])
    )
      facts.push("places the " + piece + " on the open " + m.to[0] + "-file");
    else facts.push("moves the " + piece + " from " + m.from + " to " + m.to);
  }
  return m.san + " " + facts.join(" and ") + ".";
}
function lineReason(fen: string, line: string[]) {
  const c = new Chess(fen);
  const moves = line.slice(0, 6).map((san) => c.move(san));
  if (!moves.length) return "";
  const mate = moves.find((x) => x.san.endsWith("#"));
  if (mate)
    return (
      "After " +
      moves.map((x) => x.san).join(" ") +
      ", " +
      side(mate) +
      " delivers mate."
    );
  const balance = moves.reduce(
    (n, x) =>
      n +
      (x.color === moves[0].color ? 1 : -1) *
        ((x.captured ? value[x.captured] : 0) +
          (x.promotion ? value[x.promotion] - 1 : 0)),
    0,
  );
  return (
    describe(moves[0]) +
    (balance
      ? " In the line below, " +
        (balance > 0 ? side(moves[0]) : side(moves[1])) +
        " gains " +
        Math.abs(balance) +
        " point" +
        (Math.abs(balance) === 1 ? "" : "s") +
        " of material over " +
        moves.length +
        " half-moves."
      : "")
  );
}
export function Coach({
  move,
  a,
  b,
  grade,
}: {
  move: Move;
  a?: Score;
  b?: Score;
  grade: string;
}) {
  const best = a?.line[0],
    different = best && best !== move.san;
  const loss =
    a && b ? (move.color === "w" ? 1 : -1) * (chance(a.cp) - chance(b.cp)) : 0;
  const response = b?.line.length ? lineReason(move.after, b.line) : "";
  return (
    <div className="insight">
      <p>
        {describe(move)}{" "}
        {grade === "Brilliant"
          ? "This offers material to a cheaper attacker while keeping a competitive position."
          : ""}
      </p>
      {different && a && (
        <p>
          <b>
            {loss >= 5 ? "Better was " : "Also consider "}
            {best}.
          </b>{" "}
          {describe(new Chess(move.before).move(best))}{" "}
          {loss >= 5
            ? "The played move costs about " +
              Math.round(loss) +
              " percentage points of estimated winning chances."
            : ""}
        </p>
      )}
      {response && (
        <p>
          <b>{move.color === "w" ? "Black" : "White"} can reply</b> · {response}
        </p>
      )}
    </div>
  );
}

// Reuse one worker as the user tries successive moves. Ignore superseded searches.
import { createEngine } from "./search";
const lab = createEngine(true);
export function useLine(history: Move[], depth: number) {
  const key = history.length
    ? history[0].before +
      " " +
      history.map((x) => x.lan).join(" ") +
      " " +
      depth
    : "";
  const [out, put] = useState<{
    key: string;
    score?: Score;
    before?: Score;
    error?: string;
    preview?: boolean;
  }>({ key: "" });
  const recent = useRef(new Map<string, typeof out>());
  useEffect(() => {
    if (!key || (recent.current.has(key) && !recent.current.get(key)?.preview))
      return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        for (const d of new Set([Math.min(depth, 8), depth])) {
          const scores = await lab.search(
            history,
            d,
            ctrl.signal,
            () => {},
            [],
            -1,
          );
          if (ctrl.signal.aborted) return;
          const result = {
            key,
            score: scores.at(-1),
            before: scores.at(-2),
            preview: d < depth,
          };
          recent.current.set(key, result);
          if (recent.current.size > 96)
            recent.current.delete(recent.current.keys().next().value!);
          put(result);
        }
      } catch {
        if (!ctrl.signal.aborted)
          put({
            key,
            error: "Variation analysis interrupted. Try this move again.",
          });
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key]);
  return recent.current.get(key) ?? (out.key === key ? out : { key });
}

export function ideaLines(move: Move, score?: Score) {
  const board = new Chess(move.after),
    before = new Chess(move.before);
  const enemy = board.turn();
  type Mark = {
    from: Square;
    to: Square;
    color: string;
    kind: string;
    weight: number;
  };
  const lines: Mark[] = [];
  const threat = score?.line[0] && new Chess(move.after).move(score.line[0]);
  if (threat && (threat.captured || threat.san.includes("#")))
    lines.push({
      from: threat.from,
      to: threat.to,
      kind: "Threat",
      color: "#df423d",
      weight: 15,
    });
  for (const piece of board.board().flat()) {
    if (!piece || piece.square === move.to) continue;
    const own = piece.color === move.color;
    if (own && !board.isAttacked(piece.square, enemy)) continue;
    for (const from of board.attackers(piece.square, move.color)) {
      if (
        from !== move.to &&
        before.attackers(piece.square, move.color).includes(from)
      )
        continue;
      if (
        from === move.to &&
        before.attackers(piece.square, move.color).includes(move.from)
      )
        continue;
      lines.push({
        from,
        to: piece.square,
        kind: own ? "Protects" : from === move.to ? "Attacks" : "Uncovers",
        color: own ? "#308aec" : from === move.to ? "#ed9619" : "#aa5bcc",
        weight: value[piece.type],
      });
    }
  }
  return lines.sort((a, b) => b.weight - a.weight).slice(0, 2);
}
function Ideas({
  lines,
  flip,
}: {
  lines: ReturnType<typeof ideaLines>;
  flip: boolean;
}) {
  function xy(square: Square) {
    const x = square.charCodeAt(0) - 96.5,
      y = 8.5 - Number(square[1]);
    return flip ? [8 - x, 8 - y] : [x, y];
  }
  return (
    <svg
      className="ideas"
      viewBox="0 0 8 8"
      aria-label={lines.map((l) => l.kind + " " + l.to).join(", ")}
    >
      {lines.map(({ from, to, color }, k) => {
        const [x, y] = xy(from),
          [a, b] = xy(to);
        let u = x,
          v = y;
        if (Math.abs((a - x) * (b - y)) === 2) {
          if (Math.abs(a - x) === 2) u = a;
          else v = b;
        }
        const angle = Math.atan2(b - v, a - u),
          dx = Math.cos(angle),
          dy = Math.sin(angle);
        return (
          <g key={k} fill={color} opacity=".86">
            <path
              d={["M", x, y, "L", u, v, "L", a - 0.3 * dx, b - 0.3 * dy].join(
                " ",
              )}
              stroke={color}
              strokeWidth=".13"
              strokeLinejoin="round"
              fill="none"
            />
            <path
              transform={
                "translate(" +
                a +
                " " +
                b +
                ") rotate(" +
                (angle * 180) / Math.PI +
                ")"
              }
              d="M0 0L-.38 -.22V.22Z"
            />
          </g>
        );
      })}
    </svg>
  );
}
export function Board({
  animateStep,
  ideas,
  fen,
  flip,
  last,
  score,
  play,
  badge,
  arrows,
}: {
  animateStep?: boolean;
  ideas?: ReturnType<typeof ideaLines>;
  arrows: boolean;
  fen: string;
  flip: boolean;
  last?: Move;
  score?: Score;
  play: (m: Move) => void;
  badge: string;
}) {
  const ref = useRef<HTMLDivElement>(null),
    api = useRef<ReturnType<typeof Chessground> | null>(null);
  const callback = useRef(play);
  callback.current = play;
  const [reset, setReset] = useState(0);
  useEffect(() => {
    const c = new Chess(fen),
      color = c.turn() === "w" ? "white" : "black",
      dests: Dests = new Map();
    for (const m of c.moves({ verbose: true }))
      dests.set(m.from, [...(dests.get(m.from) || []), m.to]);
    const animate =
      animateStep &&
      last &&
      api.current?.getFen() === last.before.split(" ")[0];
    const cg = Chessground(ref.current!, {
      fen: animate ? last.before : fen,
      animation: { enabled: true, duration: 120 },
      orientation: flip ? "black" : "white",
      turnColor: color,
      check: c.inCheck() ? color : false,
      lastMove: last ? [last.from, last.to] : undefined,
      premovable: { enabled: false },
      movable: {
        free: false,
        color,
        dests,
        rookCastle: false,
        events: {
          after: (from, to) => {
            try {
              const promotion = c
                .moves({ verbose: true })
                .some((x) => x.from === from && x.to === to && x.promotion)
                ? window.prompt("Promote to q, r, b or n", "q")?.toLowerCase()
                : "q";
              callback.current(c.move({ from, to, promotion }));
            } catch {
              setReset((x) => x + 1);
            }
          },
        },
      },
    });
    if (animate)
      cg.set({
        fen,
        lastMove: [last.from, last.to],
        check: c.inCheck() ? color : false,
      });
    api.current = cg;
    return () => cg.destroy();
  }, [fen, flip, reset, last]);
  useEffect(() => {
    const best =
      arrows && score?.line[0] ? new Chess(fen).move(score.line[0]) : null;
    api.current?.setAutoShapes(
      best ? [{ orig: best.from, dest: best.to, brush: "green" }] : [],
    );
  }, [arrows, score?.line[0], fen, flip, reset, last]);
  const pct = score ? Math.max(2, Math.min(98, chance(score.cp))) : 50;
  const x = last ? last.to.charCodeAt(0) - 97 : 0,
    y = last ? 8 - Number(last.to[1]) : 0;
  return (
    <div className="arena">
      <div
        className={"meter " + (flip ? "reverse" : "")}
        aria-label="Evaluation for White"
        title="Positive favors White. Negative favors Black."
      >
        <div style={{ height: pct + "%" }} />
        <b className={score && score.cp < 0 ? "negative" : ""}>
          {score ? label(score) : "–"}
        </b>
      </div>
      <div className="surface" data-grade={badge} data-fen={fen}>
        <div className="board" ref={ref} />
        {ideas?.length ? <Ideas lines={ideas} flip={flip} /> : null}
        {badge && last && (
          <i
            className={"stamp " + badge}
            title={badge}
            style={{
              left: ((flip ? 7 - x : x) + 0.84) * 12.5 + "%",
              top: ((flip ? 7 - y : y) + 0.16) * 12.5 + "%",
            }}
          >
            {
              (
                {
                  Brilliant: "!!",
                  Great: "!",
                  Best: "★",
                  Excellent: "✓",
                  Good: "✓",
                  Book: "≡",
                  Inaccuracy: "?!",
                  Mistake: "?",
                  Blunder: "??",
                  Miss: "×",
                } as Record<string, string>
              )[badge]
            }
          </i>
        )}
      </div>
    </div>
  );
}
