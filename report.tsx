import { useRef, useState, useEffect } from "react";
import { Chess, type Move } from "chess.js";
import { Chessground } from "@lichess-org/chessground";
import { sound } from "./sound";
import type { Dests } from "@lichess-org/chessground/types";
import { chance, label, type Score } from "./engine";

export type Profile = {
  name: string;
  ratings: Record<string, number>;
  date?: string;
};
const pools = ["rapid", "blitz", "bullet", "daily"];
export function Account({
  profile,
  save,
  load,
}: {
  profile: Profile;
  save: (p: Profile) => void;
  load: (name: string) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  function storeStats(
    id: string,
    data: Record<string, { last?: { rating?: number } }>,
    manual = false,
  ) {
    const ratings: Record<string, number> = {};
    for (const pool of pools) {
      const n = data["chess_" + pool]?.last?.rating;
      if (typeof n === "number" && Number.isInteger(n) && n > 0)
        ratings[pool] = n;
    }
    if (!Object.keys(ratings).length) {
      note("No standard ratings returned.");
      return;
    }
    save({
      name: id,
      ratings,
      date: new Date().toLocaleDateString() + (manual ? " (pasted)" : ""),
    });
    note("Ratings updated.");
  }
  const [name, edit] = useState(profile.name),
    [msg, note] = useState(""),
    [busy, setBusy] = useState(false);
  async function sync() {
    const id = name.trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,32}$/.test(id)) {
      note("Enter just the Chess.com username.");
      return;
    }
    const previous = id === profile.name ? profile : { name: id, ratings: {} };
    save(previous);
    edit(id);
    setBusy(true);
    note("Checking public ratings…");
    try {
      const r = await fetch(
        "https://api.chess.com/pub/player/" + id + "/stats",
        { signal: AbortSignal.timeout(15000) },
      );
      if (r.status === 404) {
        note("Username not found. Check the spelling.");
        return;
      }
      if (!r.ok) throw Error();
      storeStats(id, await r.json());
    } catch {
      note(
        "Username saved locally. Ratings unavailable. Check the public profile or import a Chess.com PGN for game-time ratings.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        onClick={() => {
          edit(profile.name);
          note("");
          dialog.current?.showModal();
        }}
      >
        {profile.name ? "@" + profile.name : "Link Chess.com"}
      </button>
      <dialog ref={dialog} className="profile">
        <button
          style={{ float: "right" }}
          onClick={() => dialog.current?.close()}
        >
          Close
        </button>
        <h2>Chess.com profile</h2>
        <p>
          Save a public username on this device to mark your moves and import
          games. No password or account verification.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sync();
          }}
        >
          <input
            aria-label="Chess.com username"
            placeholder="Chess.com username"
            disabled={busy}
            value={name}
            onChange={(e) => edit(e.target.value)}
          />{" "}
          <button className="primary" disabled={busy}>
            {profile.name && profile.name === name
              ? "Refresh ratings"
              : "Link profile"}
          </button>
        </form>
        <p role="status">{msg}</p>
        {profile.name && (
          <>
            <a
              target="_blank"
              rel="noreferrer"
              href={"https://www.chess.com/member/" + profile.name}
            >
              View @{profile.name} ↗
            </a>
            {profile.date && <p>Chess.com ratings · {profile.date}</p>}
            <div className="row">
              {pools.map((p) =>
                profile.ratings[p] ? (
                  <b key={p}>
                    {p} {profile.ratings[p]}
                  </b>
                ) : null,
              )}
            </div>
            <hr />
            <details key={profile.name}>
              <summary>Import ratings if refresh is blocked</summary>
              <p>
                Open{" "}
                <a
                  href={
                    "https://api.chess.com/pub/player/" +
                    profile.name +
                    "/stats"
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  public stats for @{profile.name}
                </a>
                . Copy the raw JSON and paste it here. Confirm the username
                first, since this file does not verify identity.
              </p>
              <textarea
                aria-label="Public stats JSON"
                placeholder="Paste public stats JSON"
                disabled={busy}
                onChange={(e) => {
                  try {
                    storeStats(profile.name, JSON.parse(e.target.value), true);
                  } catch {
                    note("Paste the complete JSON from public stats.");
                  }
                }}
              />
            </details>
            <hr />
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                note("Looking up the latest game…");
                try {
                  await load(profile.name);
                  dialog.current?.close();
                } catch {
                  note(
                    "Could not fetch the game. Export a PGN from your archive, then choose Import game.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Analyze latest game
            </button>{" "}
            <button
              disabled={busy}
              onClick={() => {
                save({ name: "", ratings: {} });
                edit("");
                note("Profile removed. Saved games stay in your library.");
              }}
            >
              Unlink
            </button>
            <p>
              <a
                target="_blank"
                rel="noreferrer"
                href={"https://www.chess.com/games/archive/" + profile.name}
              >
                Open game archive ↗
              </a>
            </p>
          </>
        )}
      </dialog>
    </>
  );
}
const categories = [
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
const lines = [
  "King’s Pawn|e4 e5",
  "Queen’s Pawn|d4 d5",
  "English|c4",
  "Réti|Nf3 d5 c4",
  "Indian Game|d4 Nf6",
  "King’s Indian|d4 Nf6 c4 g6 Nc3 Bg7 e4 d6",
  "Nimzo-Indian|d4 Nf6 c4 e6 Nc3 Bb4",
  "Queen’s Gambit|d4 d5 c4",
  "Queen’s Gambit Declined|d4 d5 c4 e6",
  "Queen’s Gambit Accepted|d4 d5 c4 dxc4",
  "Slav|d4 d5 c4 c6",
  "London System|d4 d5 Bf4",
  "Sicilian|e4 c5",
  "Open Sicilian|e4 c5 Nf3 d6 d4 cxd4 Nxd4",
  "French|e4 e6 d4 d5",
  "Caro-Kann|e4 c6 d4 d5",
  "Scandinavian|e4 d5",
  "Philidor Defense|e4 e5 Nf3 d6 d4",
  "Italian Game|e4 e5 Nf3 Nc6 Bc4",
  "Ruy Lopez|e4 e5 Nf3 Nc6 Bb5",
  "Scotch|e4 e5 Nf3 Nc6 d4",
  "Petrov|e4 e5 Nf3 Nf6",
  "Vienna|e4 e5 Nc3",
  "King’s Gambit|e4 e5 f4",
  "Pirc|e4 d6 d4 Nf6 Nc3 g6",
];
export function opening(moves: Move[]) {
  let count = 0,
    name = "";
  if (moves[0].before === new Chess().fen())
    for (const entry of lines) {
      const [title, path] = entry.split("|");
      let n = 0;
      for (const san of path.split(" ")) {
        if (moves[n]?.san !== san) break;
        n++;
      }
      count = Math.max(count, n);
      if (n === path.split(" ").length) name = title;
    }
  return { name, count };
}
export function loss(m: Move, a: Score, b: Score) {
  return m.san === a.line[0]
    ? 0
    : Math.max(0, (m.color === "w" ? 1 : -1) * (chance(a.cp) - chance(b.cp)));
}
export function special(
  j: number,
  moves: Move[],
  s: Score[],
  base: string,
  book: number,
) {
  const m = moves[j],
    a = s[j],
    b = s[j + 1];
  if (base === "Brilliant") return base;
  if (j < book && loss(m, a, b) < 5) return "Book";
  if (j > 0) {
    const swing = loss(moves[j - 1], s[j - 1], a);
    const sign = m.color === "w" ? 1 : -1;
    if (
      swing >= 10 &&
      sign * a.cp >= 170 &&
      sign * b.cp < 70 &&
      loss(m, a, b) >= 10
    )
      return "Miss";
    if (
      base === "Best" &&
      swing >= 12 &&
      sign * a.cp > 100 &&
      sign * b.cp > 100 &&
      !m.san.endsWith("#") &&
      new Chess(m.before).moves().length > 1
    )
      return "Great";
  }
  return base;
}
export function poolFor(tc: string) {
  if (!tc || !/^(\d+)(\+\d+)?$/.test(tc))
    return tc?.includes("/") ? "daily" : "";
  const [base, inc = 0] = tc.split("+").map(Number),
    seconds = base + 40 * inc;
  return seconds < 180 ? "bullet" : seconds < 600 ? "blitz" : "rapid";
}
export function Report({
  moves,
  s,
  verdict,
  names,
  headers,
  profile,
  select,
  depth,
  title,
}: {
  moves: Move[];
  s: Score[];
  verdict: (j: number) => string;
  names: string[];
  headers: Record<string, string | null | undefined>;
  profile: Profile;
  select: (list: number[]) => void;
  depth: number;
  title: string;
}) {
  const isChess = /chess\.com/i.test([headers.Site, headers.Link].join(" "));
  const pool = poolFor(headers.TimeControl || "");
  let end = false;
  const rows = moves.map((m, j) => {
    const a = s[j],
      b = s[j + 1],
      sign = m.color === "w" ? 1 : -1;
    const material = m.before
      .split(" ")[0]
      .toLowerCase()
      .split("")
      .reduce(
        (v, x) =>
          v + (x === "q" ? 9 : x === "r" ? 5 : "nb".includes(x) ? 3 : 0),
        0,
      );
    end ||= material <= 26;
    const phase = end ? "Endgame" : j < 20 ? "Opening" : "Middlegame";
    const drop = loss(m, a, b);
    return {
      j,
      side: m.color === "w" ? 0 : 1,
      grade: verdict(j),
      phase,
      drop,
      accuracy: 100 * Math.exp(-drop / 18),
      cp:
        a.mate != null || b.mate != null
          ? null
          : m.san === a.line[0]
            ? 0
            : Math.max(0, sign * (a.cp - b.cp)),
    };
  });
  type Row = (typeof rows)[number];
  const mean = (r: number[]) => r.reduce((a, b) => a + b, 0) / r.length;
  const accuracy = (r: Row[]) =>
    r.length ? mean(r.map((x) => x.accuracy)).toFixed(1) + "%" : "—";
  const players = names.map((name, k) => {
    const list = rows.filter((x) => x.side === k);
    const mine =
      !!profile.name &&
      name.toLowerCase() === profile.name &&
      !/lichess/i.test(headers.Site || "");
    const current = mine && pool ? profile.ratings[pool] : undefined;
    const rating = Number(headers[k ? "BlackElo" : "WhiteElo"]) || undefined;
    const cp = list.flatMap((x) => (x.cp == null ? [] : [x.cp]));
    const sample = list.filter((x) => x.grade !== "Book");
    const anchor = rating || (isChess ? current : undefined);
    const quality = mean(sample.map((x) => x.accuracy));
    const guess = anchor
      ? anchor + (quality - (60 + anchor / 90)) * 24
      : 1500 + (quality - 77) * 42;
    const estimate =
      sample.length < 8
        ? "—"
        : "≈ " + Math.round(Math.min(3200, Math.max(100, guess)) / 50) * 50;
    return {
      name,
      list,
      mine,
      current,
      rating,
      estimate,
      cp: cp.length ? mean(cp).toFixed(1) : "—",
    };
  });
  const keys = rows.filter((x) =>
    ["Brilliant", "Great", "Mistake", "Blunder", "Miss", "Inaccuracy"].includes(
      x.grade,
    ),
  );
  const focus = keys.filter((x) => players[x.side].mine);
  const tour = (focus.length ? focus : keys).map((x) => x.j + 1);
  return (
    <div className="report">
      <small>
        {title || "Game summary"} · D{depth} {pool && " · " + pool}
      </small>
      <table>
        <thead>
          <tr>
            <th>Performance</th>
            {players.map((p, k) => (
              <th key={k}>
                {k ? "●" : "○"} {p.name}
                {p.mine ? " (you)" : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="accuracy">
            <th>Accuracy</th>
            {players.map((p, k) => (
              <td key={k}>{accuracy(p.list)}</td>
            ))}
          </tr>
          <tr>
            <th>Game rating</th>
            {players.map((p, k) => (
              <td key={k}>{p.estimate}</td>
            ))}
          </tr>
          <tr>
            <th>Rating at play</th>
            {players.map((p, k) => (
              <td key={k}>{p.rating || "—"}</td>
            ))}
          </tr>
          {players.some((p) => p.current) && (
            <tr>
              <th>Chess.com · {pool}</th>
              {players.map((p, k) => (
                <td key={k} title={profile.date}>
                  {p.current || "—"}
                </td>
              ))}
            </tr>
          )}
          <tr>
            <th>Avg. CP loss</th>
            {players.map((p, k) => (
              <td key={k}>{p.cp}</td>
            ))}
          </tr>
          {categories.map((c) => (
            <tr key={c}>
              <th className={c}>{c}</th>
              {players.map((p, k) => {
                const hits = p.list
                  .filter((x) => x.grade === c)
                  .map((x) => x.j + 1);
                return (
                  <td key={k}>
                    <button
                      disabled={!hits.length}
                      aria-label={p.name + " " + c + " " + hits.length}
                      onClick={() => select(hits)}
                    >
                      {hits.length}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
          {["Opening", "Middlegame", "Endgame"].map((phase) => (
            <tr key={phase}>
              <th>{phase}</th>
              {players.map((p, k) => (
                <td key={k}>
                  {accuracy(p.list.filter((x) => x.phase === phase))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {tour.length > 0 && (
        <button className="primary" onClick={() => select(tour)}>
          {focus.length ? "Review my key moves" : "Review key moves"} ·{" "}
          {tour.length}
        </button>
      )}
      <details>
        <summary>How to read these estimates</summary>
        <p>
          Choose any nonzero count to step through the moves. Accuracy averages
          100 × exp(−loss / 18), using estimated winning chances lost in
          percentage points. Average centipawn loss excludes mate scores.
        </p>
        <p>
          Game rating is a rough, uncalibrated estimate for this game only. It
          adjusts the PGN rating (or matching Chess.com rating) for move
          quality. Without a rating it uses move quality alone. At least eight
          non-book moves per side are required. These are independent Rook
          scores. Short games and forced lines can inflate them.
        </p>
        <p>
          Book uses a small opening list. Great marks a strong conversion after
          a large swing. Miss marks a lost winning opportunity after an opponent
          error. Opening covers up to ten moves per side. Endgame starts at 26
          or fewer combined non-pawn material points.{" "}
          {profile.date && "Profile ratings last checked " + profile.date + "."}
        </p>
      </details>
    </div>
  );
}

export function Practice({
  audio,
  move,
  score,
  close,
}: {
  audio: boolean;
  move: Move;
  score: Score;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const [step, seek] = useState(-1),
    [feedback, say] = useState(""),
    [attempt, retry] = useState(0);
  const color = move.color === "w" ? "white" : "black";
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    const chess = new Chess(move.before);
    let last;
    for (const san of score.line.slice(0, Math.max(0, step)))
      last = chess.move(san);
    const dests: Dests = new Map();
    for (const x of chess.moves({ verbose: true }))
      dests.set(x.from, [...(dests.get(x.from) || []), x.to]);
    const cg = Chessground(ref.current!, {
      fen: chess.fen(),
      orientation: color,
      turnColor: chess.turn() === "w" ? "white" : "black",
      lastMove: last ? [last.from, last.to] : undefined,
      viewOnly: step >= 0,
      movable: {
        free: false,
        color,
        dests,
        rookCastle: false,
        events: {
          after: (from, to) => {
            const promotion =
              dests.has(from) &&
              chess
                .moves({ verbose: true })
                .some((x) => x.from === from && x.to === to && x.promotion)
                ? window.prompt("Promote to q, r, b or n", "q")?.toLowerCase()
                : "q";
            try {
              const m = chess.move({ from, to, promotion });
              if (audio) sound(m);
              if (m.san === score.line[0]) {
                say("Correct! " + m.san + " · " + label(score));
                seek(1);
              } else {
                say(
                  m.san + " was legal. Try to find Stockfish’s first choice.",
                );
                retry((n) => n + 1);
              }
            } catch {
              retry((n) => n + 1);
            }
          },
        },
      },
    });
    return () => cg.destroy();
  }, [step, attempt, move, score]);
  return (
    <dialog className="practice" ref={dialog} onCancel={close}>
      <div className="row">
        <small>{color.toUpperCase()} TO PLAY</small>
        <button onClick={close}>Close</button>
      </div>
      <h3>
        {step < 0
          ? "Find the best move"
          : score.line.slice(0, step).join(" ") || "Starting position"}
      </h3>
      <div className="board" ref={ref} />
      <p role="status">
        {feedback || "Move a piece or explore the engine line."}
      </p>
      {step < 0 ? (
        <button
          onClick={() => {
            seek(1);
            say("Preferred line · " + label(score));
          }}
        >
          Show line
        </button>
      ) : (
        <nav>
          <button disabled={!step} onClick={() => seek(step - 1)}>
            ←
          </button>
          <button
            onClick={() => {
              seek(-1);
              say("");
            }}
          >
            Retry
          </button>
          <button
            disabled={step === score.line.length}
            onClick={() => seek(step + 1)}
          >
            →
          </button>
        </nav>
      )}
    </dialog>
  );
}
