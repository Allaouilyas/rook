import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Move } from "chess.js";
import {
  download,
  annotate,
  defaults,
  identify,
  playedAt,
  restore,
  type Game,
  type Note,
  type Options,
} from "./library";
import { accuracyOf, chance, label, type Score } from "./engine";
export function Settings({
  value,
  onChange,
  close,
}: {
  value: Options;
  onChange: (p: Options) => void;
  close: () => void;
}) {
  const set = (p: Partial<Options>) => onChange({ ...value, ...p });
  function choice(k: keyof Options, title: string, items: string[]) {
    return (
      <label>
        {title}
        <select
          value={String(value[k])}
          onChange={(e) => set({ [k]: e.target.value })}
        >
          {items.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <dialog
      className="prefs"
      ref={(x) => {
        if (x && !x.open) x.showModal();
      }}
      onCancel={close}
    >
      <button style={{ float: "right" }} onClick={close}>
        Done
      </button>
      <h2>Preferences</h2>
      {choice("mode", "Recommendations", [
        "On demand",
        "Persistent",
        "Always visible",
      ])}
      {choice("detail", "Explanation", ["Concise", "Standard", "Detailed"])}
      {choice("theme", "Interface", ["Dark", "Light"])}
      {choice("board", "Board", ["Sage", "Ocean", "Walnut"])}
      <label>
        Desktop board width · {value.size}%
        <input
          type="range"
          min="42"
          max="67"
          value={value.size}
          onChange={(e) => set({ size: +e.target.value })}
        />
      </label>
      <label>
        Playback · {value.speed / 1000}s
        <input
          type="range"
          min="500"
          max="4000"
          step="50"
          value={value.speed}
          onChange={(e) => set({ speed: +e.target.value })}
        />
      </label>
      <label>
        Evaluation bar
        <input
          type="checkbox"
          checked={value.bar}
          onChange={() => set({ bar: !value.bar })}
        />
      </label>
      <label>
        Recommendation arrows
        <input
          type="checkbox"
          checked={value.arrows}
          onChange={() => set({ arrows: !value.arrows })}
        />
      </label>
      <label>
        My name for progress
        <input
          placeholder="PGN player name"
          value={value.player}
          onChange={(e) => set({ player: e.target.value })}
        />
      </label>
      <label>
        Cloud preview (optional)
        <input
          type="checkbox"
          checked={!!value.cloudPreview}
          onChange={(e) => set({ cloudPreview: e.target.checked })}
        />
      </label>
      <p>
        For new completed games, share selected board positions with Lichess and
        StockfishOnline for preliminary evaluations. No player names or full
        PGN. Final checks use local Stockfish. Changes apply to the next
        analysis.
      </p>
      <p>Manage automatic review and public usernames in Profiles.</p>{" "}
      <button onClick={() => onChange(defaults)}>Restore defaults</button>
    </dialog>
  );
}
export function Graph({
  pending,
  moves,
  notes,
  s,
  at,
  total,
  go,
  hide,
}: {
  pending: boolean;
  s: Score[];
  moves: Move[];
  notes: Note[];
  at: number;
  total: number;
  go: (i: number) => void;
  hide: boolean;
}) {
  const box = useRef<SVGSVGElement>(null);
  const [width, resize] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.contentRect.width),
    );
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const [preview, peek] = useState<number | null>(null);
  const xAt = (ply: number) =>
    Math.max(4, Math.min(width - 4, (width * ply) / total));
  const heightAt = (ply: number) => 100 - chance(s[ply].cp);
  const hint =
    preview !== null && !hide && s[preview]
      ? { x: xAt(preview), y: heightAt(preview), value: label(s[preview]) }
      : null;
  function seek(x: number, move = true) {
    const rect = box.current!.getBoundingClientRect();
    const ply = Math.max(
      0,
      Math.min(total, Math.round(((x - rect.left) / rect.width) * total)),
    );
    peek(ply);
    if (move) go(ply);
  }
  return (
    <div className="chart">
      {pending && !hide && (
        <div
          aria-hidden="true"
          className="pendingChart"
          style={{ left: (100 * Math.max(0, s.length - 1)) / total + "%" }}
        />
      )}
      <svg
        ref={box}
        viewBox="0 0 600 80"
        preserveAspectRatio="none"
        role="slider"
        aria-label="Game position"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={at}
        aria-valuetext={
          at
            ? moves[at - 1]?.san +
              " " +
              (hide ? "" : (notes[at - 1]?.grade ?? ""))
            : "Start"
        }
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seek(e.clientX);
        }}
        onPointerMove={(e) => {
          seek(e.clientX, e.currentTarget.hasPointerCapture(e.pointerId));
        }}
        onPointerLeave={() => peek(null)}
        onPointerCancel={() => peek(null)}
        onPointerUp={(e) => {
          if (e.pointerType === "touch") peek(null);
        }}
      >
        {!hide && s.length > 0 && (
          <path
            fill="#fff"
            d={
              "M0 80 " +
              s
                .map(
                  (x, j) =>
                    "L" + (j / total) * 600 + " " + (80 - 0.8 * chance(x.cp)),
                )
                .join(" ") +
              " L" +
              ((s.length - 1) / total) * 600 +
              " 80Z"
            }
          />
        )}
        <path stroke="#999694" d="M0 40H600" />
        <path
          stroke="#ba763a"
          opacity=".7"
          strokeWidth="1.5"
          d={"M" + (at / total) * 600 + " 0v80"}
        />
      </svg>
      {!hide &&
        notes.map((note, j) => {
          const ply = j + 1;
          if (!s[ply]) return null;
          const critical =
            note.drop >= 5 ||
            ["Great", "Brilliant"].includes(note.grade) ||
            moves[j].san.endsWith("#");
          const size = critical
            ? Math.min(8, Math.max(4, (width / total) * 0.85))
            : Math.min(4, Math.max(1.5, (width / total) * 0.55));
          return (
            <i
              key={ply}
              aria-hidden="true"
              className={"moveDot " + note.grade + (critical ? " keyDot" : "")}
              style={{
                left: xAt(ply),
                top: "clamp(4px," + heightAt(ply) + "%,100% - 4px)",
                width: size,
              }}
            />
          );
        })}
      {hint && (
        <div
          aria-hidden="true"
          className={"momentHint" + (hint.x > width - 78 ? " leftHint" : "")}
          style={{
            left: hint.x,
            top: "clamp(15px," + hint.y + "%,100% - 15px)",
          }}
        >
          {hint.value}
        </div>
      )}
    </div>
  );
}
export function Recommendations({
  children,
  tone,
  controls,
  move,
  a,
  b,
  mode,
  detail,
  explore,
  retry,
}: {
  children: React.ReactNode;
  tone: string;
  controls?: React.ReactNode;
  move?: Move;
  a?: Score;
  b?: Score;
  mode: string;
  detail: string;
  explore: (before: boolean, line: string[], preview: boolean) => void;
  retry: () => void;
}) {
  const [view, choose] = useState("");
  const [extras, toggleExtras] = useState(false);
  const enabled = (v: string) => view === v || view === "Analysis";
  const best = move && a?.line[0],
    reply = b?.line[0];
  const pick = (v: string) => choose(view === v ? "" : v);
  return (
    <div className="recs" data-mode={mode}>
      <div className="coachNote" data-grade={tone}>
        {children}
        {(best || reply) && (
          <>
            <button
              className="toggleAnalysis"
              aria-expanded={!!view}
              onClick={() => choose(view ? "" : "Analysis")}
            >
              {view ? "▾ Hide analysis" : "▸ Analysis"}
            </button>
            {view && (
              <div className="insideAnalysis">
                {" "}
                {enabled("Best") && best && a && (
                  <div className="bestChoice">
                    <div>
                      <small>
                        BEFORE {move.san} · {label(a)}
                      </small>
                      <b>{best}</b>
                      <p>
                        {best === move.san
                          ? "You played the top choice."
                          : describeMove(move.before, best)}
                      </p>
                      {detail !== "Concise" && (
                        <p>{a.line.slice(0, 6).join(" ")}</p>
                      )}
                    </div>
                    <button onClick={() => explore(true, a.line, true)}>
                      Show on board
                    </button>
                  </div>
                )}
                {enabled("Best") && a?.second && (
                  <button
                    className="pv"
                    onClick={() => explore(true, a.second!.line, false)}
                  >
                    Alternative · {label(a.second)} ·{" "}
                    {a.second.line.slice(0, 5).join(" ")}
                  </button>
                )}
                {enabled("Reply") && reply && b && (
                  <button
                    className="pv"
                    onClick={() => explore(false, b.line, true)}
                  >
                    {move ? "After " + move.san : "Start"} · {reply} ·{" "}
                    {label(b)}　↗
                  </button>
                )}
                {enabled("Line") && reply && b && (
                  <button
                    className="pv"
                    onClick={() => explore(false, b.line, false)}
                  >
                    From here · {b.line.join(" ")}　→
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <div className="actions">
        {best && (
          <button aria-pressed={enabled("Best")} onClick={() => pick("Best")}>
            Best
          </button>
        )}
        {controls}
        {(move || reply) && (
          <button
            aria-label="More actions"
            aria-expanded={extras}
            onClick={() => {
              toggleExtras(!extras);
              if (extras && ["Line", "Reply"].includes(view)) choose("");
            }}
          >
            •••
          </button>
        )}
      </div>
      {extras && (
        <div className="actions extras">
          {reply && (
            <>
              <button
                aria-pressed={enabled("Reply")}
                onClick={() => pick("Reply")}
              >
                Reply
              </button>
              <button
                aria-pressed={enabled("Line")}
                onClick={() => pick("Line")}
              >
                Line
              </button>
            </>
          )}
          {best && <button onClick={retry}>Retry</button>}
          {move && (
            <button onClick={() => explore(true, [], false)}>
              Try another
            </button>
          )}
        </div>
      )}
    </div>
  );
}
import { describe } from "./coach";
function week(date = "") {
  const d = new Date(date.replaceAll(".", "-"));
  if (!Number.isFinite(+d)) return "Unknown";
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
function describeMove(fen: string, san: string) {
  return describe(new Chess(fen).move(san));
}
import { matches, type Link } from "./profiles";
export function Collection({
  account,
  page,
  games,
  save,
  select,
  player,
  importGame,
}: {
  account?: Link;
  page: string;
  games: Game[];
  save: (g: Game[]) => void;
  select: (g: Game, i?: number, puzzle?: boolean, line?: string[]) => void;
  player: string;
  importGame: () => void;
}) {
  const [text, query] = useState(""),
    [filter, pick] = useState("All games"),
    [sort, order] = useState("Recent"),
    [msg, note] = useState(""),
    [who, setWho] = useState(player);
  const [speed, setSpeed] = useState(""),
    [result, byResult] = useState(""),
    [min, setMin] = useState(0);
  const scoped = useMemo(
    () => (account ? games.filter((g) => matches(g, account)) : games),
    [games, account],
  );
  const list = scoped
    .filter(
      (g) =>
        (!speed || speed === g.speed) &&
        (!result || result === g.result) &&
        (!min ||
          (!!g.accuracy &&
            (account
              ? g.accuracy[
                  g.players?.[0]?.toLowerCase() === account.name ? 0 : 1
                ]
              : Math.max(...g.accuracy)) >= min)) &&
        (
          g.title +
          " " +
          playedAt(g).text +
          " " +
          g.date +
          " " +
          g.book +
          " " +
          g.speed
        )
          .toLowerCase()
          .includes(text.toLowerCase()) &&
        (filter === "All games" ||
          (filter === "Favorites"
            ? g.star
            : filter === "Reviewed"
              ? g.checked
              : filter === "Bookmarks"
                ? g.marks?.length
                : filter === "Variations"
                  ? g.lines?.length
                  : filter === "Unreviewed"
                    ? !g.s.length
                    : !g.checked && g.s.length > 0)),
    )
    .sort((a, b) =>
      sort === "Player"
        ? a.title.localeCompare(b.title)
        : sort === "Game date"
          ? playedAt(b).sort.localeCompare(playedAt(a).sort)
          : (b.updated || 0) - (a.updated || 0),
    );
  const people = useMemo(
    () => Array.from(new Set(scoped.flatMap((g) => g.players || []))),
    [scoped],
  );
  function patch(g: Game, x: Partial<Game>) {
    save(games.map((y) => (y === g ? { ...y, ...x } : y)));
  }
  const rows = useMemo(
    () =>
      scoped.flatMap((g) => {
        if (!g.s.length) return [];
        const { moves, players } = identify(g.pgn);
        return (g.notes || []).flatMap((n, j) => {
          const k = moves[j].color === "w" ? 0 : 1;
          if (who && players[k].toLowerCase() !== who.toLowerCase()) return [];
          const a = g.s[j],
            attempt = g.attempts?.[j + 1];
          return [{ ...n, g, j, k, a, attempt, m: moves[j] }];
        });
      }),
    [scoped, who],
  );
  const puzzles = rows
    .filter(
      (x) =>
        x.g.checked &&
        x.drop >= 10 &&
        x.a.confirmed &&
        x.a.depth >= 12 &&
        x.a.second &&
        x.a.line[0] !== x.m.san &&
        Math.abs(chance(x.a.cp) - chance(x.a.second.cp)) > 4,
    )
    .sort((a, b) => (a.attempt?.due || 0) - (b.attempt?.due || 0));
  const completed = rows.filter((x) => x.g.checked);
  const avg = (r: typeof rows) =>
    accuracyOf(r) == null ? "—" : accuracyOf(r)!.toFixed(1) + "%";
  const grouped = (key: (x: (typeof rows)[number]) => string) =>
    Array.from(new Set(completed.map(key)))
      .map((k) => {
        const arr = completed.filter((x) => key(x) === k);
        return {
          k,
          n: new Set(arr.map((x) => x.g)).size,
          acc: avg(arr),
          errors: arr.filter((x) => x.drop >= 10).length,
        };
      })
      .sort((a, b) => b.n - a.n)
      .slice(0, 10);
  const issues = Array.from(
    new Set(completed.filter((x) => x.drop >= 10).map((x) => x.theme)),
  )
    .map((k) => ({
      k,
      hits: completed.filter((x) => x.theme === k && x.drop >= 10),
    }))
    .filter((x) => new Set(x.hits.map((y) => y.g)).size >= 3);
  return (
    <div className="collection">
      <div className="row">
        <h1>{page}</h1>
        <small>
          {account ? account.site + " · " + account.name : "All accounts"}
        </small>
        {page === "Library" ? (
          <>
            <p style={{ flexBasis: "100%", margin: 0 }}>
              Games and reviews save automatically in this browser. Clearing
              site data removes them. Backup is optional for recovery or moving
              devices.
            </p>
            {navigator.storage?.persist && (
              <button
                onClick={async () => {
                  try {
                    note(
                      (await navigator.storage.persist())
                        ? "Persistent storage enabled. Clearing site data still deletes reviews."
                        : "The browser declined persistent storage. Normal autosave still applies.",
                    );
                  } catch {
                    note(
                      "Persistent storage unavailable. Check browser settings.",
                    );
                  }
                }}
              >
                Keep on device
              </button>
            )}
            <button className="primary" onClick={importGame}>
              Import PGN
            </button>
            <button
              onClick={() =>
                download(
                  "rook-backup.json",
                  JSON.stringify({ version: 2, games }),
                )
              }
            >
              Backup
            </button>
            <label className="file">
              Restore
              <input
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const incoming = restore(JSON.parse(await f.text()).games);
                    const merged = new Map(games.map((g) => [g.id, g]));
                    for (const g of incoming) {
                      const old = merged.get(g.id);
                      if (
                        !old ||
                        g.s.length > old.s.length ||
                        (g.s.length === old.s.length && g.depth > old.depth)
                      )
                        merged.set(g.id, g);
                    }
                    save([...merged.values()]);
                    note(
                      "Backup merged. Equal reviews already on this device were kept.",
                    );
                  } catch {
                    note("Invalid backup. Library unchanged.");
                  }
                }}
              />
            </label>
          </>
        ) : (
          <select
            aria-label="Player"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          >
            <option value="">Both sides</option>
            {[...new Set([who, ...people])].filter(Boolean).map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      {page === "Library" ? (
        <>
          <div className="row">
            <input
              placeholder="Player, opening or date"
              value={text}
              onChange={(e) => query(e.target.value)}
            />
            <button
              aria-pressed={filter === "Reviewed"}
              onClick={() =>
                pick(filter === "Reviewed" ? "All games" : "Reviewed")
              }
            >
              My Reviews
            </button>
            <select
              aria-label="Time control"
              value={speed}
              onChange={(e) => setSpeed(e.target.value)}
            >
              <option value="">All speeds</option>
              {[...new Set(scoped.map((g) => g.speed).filter(Boolean))].map(
                (x) => (
                  <option key={x}>{x}</option>
                ),
              )}
            </select>
            <select
              aria-label="Result"
              value={result}
              onChange={(e) => byResult(e.target.value)}
            >
              <option value="">All results</option>
              <option>1-0</option>
              <option>0-1</option>
              <option>1/2-1/2</option>
            </select>
            <select
              aria-label="Minimum accuracy"
              value={min}
              onChange={(e) => setMin(+e.target.value)}
            >
              {[0, 50, 70, 80, 90].map((n) => (
                <option key={n} value={n}>
                  {n ? n + "%+ accuracy" : "Any accuracy"}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter"
              value={filter}
              onChange={(e) => pick(e.target.value)}
            >
              {[
                "All games",
                "Favorites",
                "Bookmarks",
                "Variations",
                "Unreviewed",
                "Reviewed",
                "In progress",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => order(e.target.value)}
            >
              {["Recent", "Game date", "Player"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <p role="status">
            {msg || list.length + " games · stored in this browser"}
          </p>
          {list.map((g) => (
            <article key={g.id}>
              <div className="row">
                <button
                  aria-label="Favorite"
                  onClick={() => patch(g, { star: !g.star })}
                >
                  {g.star ? "★" : "☆"}
                </button>
                <button onClick={() => select(g)}>{g.title}</button>
                <small>
                  {g.site || "PGN"} · {playedAt(g).text} · {g.result} ·{" "}
                  {g.speed} ·{" "}
                  {g.checked
                    ? "Reviewed D" + g.depth
                    : g.s.length + " positions"}{" "}
                  {g.book}
                </small>
              </div>
              <div className="row">
                {g.checked && (
                  <small>
                    White / Black ·{" "}
                    {g.accuracy
                      ?.map((n) => (n < 0 ? "—" : n.toFixed(1) + "%"))
                      .join(" / ")}{" "}
                    · {g.notes?.filter((x) => x.grade === "Mistake").length}{" "}
                    mistakes ·{" "}
                    {g.notes?.filter((x) => x.grade === "Blunder").length}{" "}
                    blunders
                  </small>
                )}
                {g.marks?.map((j) => (
                  <button key={j} onClick={() => select(g, j)}>
                    ◆ {j}
                  </button>
                ))}
                {g.lines?.map((line, k) => (
                  <button
                    key={k}
                    onClick={() => select(g, line.root, false, line.san)}
                  >
                    ↳ {line.san.slice(0, 4).join(" ")}
                  </button>
                ))}
                <button onClick={() => download("game.pgn", g.pgn)}>PGN</button>
                <button onClick={() => download("annotated.pgn", annotate(g))}>
                  Annotated PGN
                </button>
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        "Remove this game and its analysis from this browser?",
                      )
                    )
                      save(games.filter((x) => x !== g));
                  }}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </>
      ) : page === "Training" ? (
        <>
          <p>
            {puzzles.filter((x) => x.attempt?.wins).length} solved ·{" "}
            {puzzles.length} exercises. Positions with a clear engine preference
            at depth 12 or higher appear here. Due exercises come first.
          </p>
          {!puzzles.length && (
            <p>
              Complete a review or use Deepen on a missed move to check two
              candidate lines.
            </p>
          )}
          {puzzles.map((x) => (
            <article key={x.g.id + "-" + x.j}>
              <small>
                {x.g.title} · {x.k ? "Black" : "White"} ·{" "}
                {x.attempt?.wins
                  ? "Solved · " + new Date(x.attempt.due).toLocaleDateString()
                  : x.attempt
                    ? "Try again"
                    : "New"}
              </small>
              <h3>
                Move {x.m.before.split(" ")[5]} · {x.theme}
              </h3>
              <button
                className="primary"
                onClick={() => select(x.g, x.j + 1, true)}
              >
                Solve
              </button>{" "}
              <button onClick={() => select(x.g, x.j + 1)}>
                Review position
              </button>
            </article>
          ))}
        </>
      ) : (
        <>
          <p>
            {who || "Both sides combined"} ·{" "}
            {new Set(completed.map((x) => x.g)).size} completed games ·{" "}
            {completed.length} moves
          </p>
          <div className="stats">
            {[
              ["Accuracy", avg(completed)],
              ...["Blunder", "Mistake", "Miss"].map((k) => [
                k,
                completed.filter((x) => x.grade === k).length,
              ]),
              [
                "Solved",
                puzzles.filter((x) => x.attempt?.wins).length +
                  "/" +
                  puzzles.length,
              ],
            ].map(([k, n]) => (
              <div key={k}>
                <small>{k}</small>
                <h2>{n}</h2>
              </div>
            ))}
          </div>
          <h2>Accuracy by game</h2>
          {games
            .filter((g) => g.checked)
            .sort((a, b) => playedAt(b).sort.localeCompare(playedAt(a).sort))
            .map((g) => {
              const r = completed.filter((x) => x.g === g);
              return r.length ? (
                <button className="trend" key={g.id} onClick={() => select(g)}>
                  {playedAt(g).text} · {g.title}{" "}
                  <meter min={0} max={100} value={parseFloat(avg(r))} />{" "}
                  {avg(r)}
                </button>
              ) : null;
            })}
          <h2>Patterns to revisit</h2>
          {!issues.length ? (
            <p>
              No repeated error theme across three different reviewed games yet.
            </p>
          ) : (
            issues.map(({ k, hits }) => (
              <article key={k}>
                {k} · {hits.length} decisions
                <div className="row">
                  {hits.slice(0, 6).map((x) => (
                    <button
                      key={String(x.g.id) + x.j}
                      onClick={() => select(x.g, x.j + 1)}
                    >
                      {x.g.title} · {x.m.san}
                    </button>
                  ))}
                </div>
              </article>
            ))
          )}
          <div className="groups">
            {["Phase", "Color", "Time control", "Opening", "Week starting"].map(
              (title, i) => (
                <article key={title}>
                  <h3>{title}</h3>
                  <small>Games · Accuracy · Losses of 10+ points</small>
                  {grouped(
                    (x) =>
                      [
                        x.phase,
                        x.k ? "Black" : "White",
                        x.g.speed || "Unknown",
                        x.g.book || "Other",
                        week(x.g.date),
                      ][i],
                  ).map((v) => (
                    <p key={v.k}>
                      <b>{v.k}</b>　{v.n} · {v.acc} · {v.errors}
                    </p>
                  ))}
                </article>
              ),
            )}
          </div>
        </>
      )}
    </div>
  );
}
