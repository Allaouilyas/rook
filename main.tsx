import { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Chess } from "chess.js";
import { Board, Coach, useLine } from "./coach";
import type { Move } from "chess.js";
import "@lichess-org/chessground/assets/chessground.base.css";
import "@lichess-org/chessground/assets/chessground.cburnett.css";
import { get, set } from "idb-keyval";
import { analyze, grade, label, chance, type Score } from "./engine";
import "./style.css";
import {
  Account,
  Report,
  Practice,
  special,
  opening,
  type Profile,
} from "./report";
import "./report.css";
import "./studio.css";
import { Archive } from "./archive";
import { sound, unlock } from "./sound";
const demo =
  '[White "Paul Morphy"]\n[Black "Duke & Count"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0';
function parse(pgn: string) {
  const c = new Chess();
  c.loadPgn(pgn.trim());
  const moves = c.history({ verbose: true });
  if (!moves.length) throw Error("No moves");
  const h = c.getHeaders();
  const comments = new Map(c.getComments().map((x) => [x.fen, x.comment]));
  const clocks = moves.map(
    (x) => comments.get(x.after)?.match(/\[%clk\s+([\d:.]+)\]/)?.[1],
  );
  const seconds = (time: string) =>
    time.split(":").reduce((a, b) => a * 60 + Number(b), 0);
  const control = h.TimeControl?.match(/^(\d+)(?:\+(\d+))?$/);
  const elapsed = clocks.map((time, j) => {
    if (!time || !control) return "";
    const last =
      j < 2
        ? Number(control[1])
        : clocks[j - 2]
          ? seconds(clocks[j - 2]!)
          : NaN;
    const used = last + Number(control[2] || 0) - seconds(time);
    return used >= 0 ? " · " + Number(used.toFixed(1)) + "s" : "";
  });
  return {
    clocks,
    elapsed,
    moves,
    headers: h,
    white: h.White === "?" ? "White" : h.White,
    black: h.Black === "?" ? "Black" : h.Black,
    result: h.Result,
  };
}
async function recent(site: string, name: string) {
  const user = encodeURIComponent(name.trim());
  async function read(url: string) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Error(String(r.status));
    return r;
  }
  if (site === "Lichess")
    return (
      await read(
        "https://lichess.org/api/games/user/" +
          user +
          "?max=1&finished=true&ongoing=false&perfType=bullet,blitz,rapid,classical,correspondence",
      )
    ).text();
  const base = "https://api.chess.com/pub/player/" + user + "/games/";
  const month = (await (await read(base + "archives")).json()).archives
    .at(-1)
    ?.slice(-7);
  if (!/^\d{4}\/\d{2}$/.test(month)) throw Error();
  return (await (await read(base + month)).json()).games
    .reverse()
    .find((g: { rules: string }) => g.rules === "chess").pgn;
}
type Game = { pgn: string; title: string; s: Score[]; depth: number };
const key = "rook1" + location.pathname;
function App({
  saved,
}: {
  saved?: { games: Game[]; depth: number; flip: boolean; profile?: Profile };
}) {
  const [games, save] = useState<Game[]>(
    saved?.games || [
      { pgn: demo, title: "Opera Game · 1858", s: [], depth: 14 },
    ],
  );
  const game = games[0],
    s = game.s;
  const { moves, white, black, result, headers, clocks, elapsed } = useMemo(
    () => parse(game.pgn),
    [game.pgn],
  );
  const [profile, saveProfile] = useState<Profile>(
    saved?.profile || { name: "", ratings: {} },
  );
  const [summary, show] = useState(true),
    [tour, setTour] = useState<number[]>([]),
    [practice, train] = useState(false);
  const book = useMemo(() => opening(moves), [moves]);
  const complete = s.length === moves.length + 1;
  const [i, setPosition] = useState(game.pgn === demo ? 31 : 1),
    [flip, turn] = useState(saved?.flip || false),
    [depth, choose] = useState(saved?.depth || 14);
  const [error, warn] = useState(""),
    [busy, run] = useState(0),
    [site, change] = useState("Lichess"),
    [offline, ready] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    user = useRef<HTMLInputElement>(null),
    job = useRef<AbortController | null>(null);
  const m = moves[i - 1],
    a = s[i - 1],
    b = s[i];
  const grades = useMemo(() => new WeakMap<Score, string>(), [moves]);
  const verdict = (j: number) => {
    if (j < 0 || !s[j + 1]) return "";
    if (!grades.has(s[j + 1]))
      grades.set(
        s[j + 1],
        special(j, moves, s, grade(moves[j], s[j], s[j + 1]), book.count),
      );
    return grades.get(s[j + 1])!;
  };
  useEffect(() => {
    set(key, { games, depth, flip, profile }).catch(() =>
      warn("Storage full or blocked. Changes may be temporary."),
    );
  }, [games, depth, flip, profile]);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .register("./sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(() => ready(true))
        .catch(() => warn("Offline cache unavailable."));
  }, []);

  type Branch = { root: number; path: Move[]; cursor: number };
  const [variation, branch] = useState<Branch | null>(null);
  const [arrows, toggle] = useState(true);
  const [auto, autoplay] = useState(false);
  useEffect(() => {
    if (!auto) return;
    if (
      (variation
        ? variation.cursor >= variation.path.length
        : i >= moves.length) ||
      practice
    ) {
      autoplay(false);
      return;
    }
    const timer = setTimeout(() => step(1), 1550);
    return () => clearTimeout(timer);
  }, [auto, variation, i, moves, practice]);
  const [audio, mute] = useState(() => {
    try {
      return localStorage.getItem(key + "audio") !== "off";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    function enable() {
      if (audio) unlock();
    }
    window.addEventListener("pointerdown", enable);
    window.addEventListener("keydown", enable);
    return () => {
      window.removeEventListener("pointerdown", enable);
      window.removeEventListener("keydown", enable);
    };
  }, [audio]);
  const path = variation?.path.slice(0, variation.cursor) || [];
  const history =
    variation && path.length
      ? [...moves.slice(0, variation.root), ...path]
      : [];
  const analysis = useLine(history, depth);
  const current = variation ? path.at(-1) || moves[variation.root - 1] : m;
  const evaluation = variation
    ? path.length
      ? analysis.score
      : s[variation.root]
    : b;
  const currentFen = current?.after || moves[0].before;
  const previous = useRef(current);
  useEffect(() => {
    if (current && previous.current !== current && audio) sound(current);
    previous.current = current;
  }, [current, audio]);
  function jump(index: number) {
    branch(null);
    setPosition(index);
  }
  function navigate(index: number) {
    jump(index);
    show(false);
  }
  function play(move: Move) {
    autoplay(false);
    show(false);
    branch({
      root: variation?.root ?? i,
      path: [...path, move],
      cursor: path.length + 1,
    });
  }
  function explore(root: number, line: string[], preview = false) {
    autoplay(false);
    const c = new Chess(moves[root - 1]?.after || moves[0].before);
    const path = line.map((san) => c.move(san));
    if (preview) toggle(true);
    branch({ root, path, cursor: path.length && !preview ? 1 : 0 });
    show(false);
  }
  function step(delta: number) {
    if (variation)
      branch({
        ...variation,
        cursor: Math.max(
          0,
          Math.min(variation.cursor + delta, variation.path.length),
        ),
      });
    else navigate(Math.max(0, Math.min(i + delta, moves.length)));
  }
  function player(blackSide: boolean) {
    const idx = variation?.root ?? i;
    const color = blackSide ? "b" : "w";
    const lastIndex = moves[idx - 1]?.color === color ? idx - 1 : idx - 2;
    const captured = [...moves.slice(0, idx), ...path]
      .filter((x) => x.color === color && x.captured)
      .map(
        (x) => ({ q: "♛", r: "♜", b: "♝", n: "♞", p: "♟", k: "" })[x.captured!],
      )
      .join("");
    const name = blackSide ? black : white,
      rating = blackSide ? headers.BlackElo : headers.WhiteElo;
    return (
      <div className="player">
        <i className={blackSide ? "darkPiece" : ""}>{blackSide ? "♚" : "♔"}</i>
        <b>{name}</b>
        {Number(rating) > 0 && <small>{rating}</small>}
        <div className="captures">{captured}</div>
        {clocks[lastIndex] && <b className="clock">{clocks[lastIndex]}</b>}
        <small>
          {currentFen.split(" ")[1] === (blackSide ? "b" : "w")
            ? "● To move"
            : ""}
        </small>
      </div>
    );
  }

  useEffect(() => {
    document
      .querySelector(".moves .active")
      ?.scrollIntoView({ block: "nearest" });
    function keydown(e: KeyboardEvent) {
      if (
        document.querySelector("dialog[open]") ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [i, moves, variation]);
  function stop() {
    autoplay(false);
    job.current?.abort();
    run(0);
  }
  async function review(g: Game) {
    branch(null);
    setTour([]);
    show(true);
    stop();
    warn("");
    const ctrl = (job.current = new AbortController());
    try {
      await analyze(parse(g.pgn).moves, depth, ctrl.signal, (scores, n) => {
        if (ctrl.signal.aborted) return;
        run(n);
        save((old) => [
          { ...g, s: scores, depth },
          ...old.filter((x) => x.pgn !== g.pgn),
        ]);
      });
    } catch (e) {
      if (!ctrl.signal.aborted) warn(String(e));
    } finally {
      if (!ctrl.signal.aborted) run(0);
    }
  }
  function load(pgn: string) {
    try {
      const p = parse(pgn);
      if (profile.name && p.black.toLowerCase() === profile.name) turn(true);
      else if (profile.name && p.white.toLowerCase() === profile.name)
        turn(false);
      dialog.current?.close();
      jump(1);
      review({ pgn, title: p.white + " vs " + p.black, s: [], depth });
    } catch {
      warn("Enter one valid standard chess PGN with moves.");
    }
  }
  const status = busy
    ? "Stop · " + s.length + "/" + (moves.length + 1)
    : s.length === moves.length + 1
      ? "Analyze again"
      : "Analyze game";
  const point = (j: number) => (j / moves.length) * 600;
  return (
    <>
      <header>
        <strong>♜ Rook</strong>
        <button
          aria-label="Sound"
          aria-pressed={audio}
          onClick={() => {
            try {
              localStorage.setItem(key + "audio", audio ? "off" : "on");
            } catch {}
            if (!audio) {
              unlock();
              sound();
            }
            mute(!audio);
          }}
        >
          {audio ? "Sound on" : "Muted"}
        </button>
        <Archive
          key={profile.name}
          name={profile.name}
          open={(pgn) => {
            const g = games.find((x) => x.pgn === pgn);
            if (g) {
              stop();
              setTour([]);
              show(true);
              save([g, ...games.filter((x) => x !== g)]);
              jump(1);
            } else load(pgn);
          }}
        />
        <Account
          profile={profile}
          save={saveProfile}
          load={async (name) => load(await recent("Chess.com", name))}
        />
        <select
          aria-label="Game library"
          value={0}
          onChange={(e) => {
            stop();
            setTour([]);
            show(true);
            const g = games[+e.target.value];
            save([g, ...games.filter((x) => x !== g)]);
            jump(1);
          }}
        >
          {games.map((g, k) => (
            <option key={k} value={k}>
              {g.title}
            </option>
          ))}
        </select>
        <button
          className="primary"
          onClick={() => {
            warn("");
            if (profile.name) {
              change("Chess.com");
              user.current!.value = profile.name;
            }
            dialog.current?.showModal();
          }}
        >
          ＋ Import game
        </button>
      </header>
      <main>
        <section>
          {player(!flip)}
          <Board
            fen={currentFen}
            last={current}
            flip={flip}
            score={evaluation}
            arrows={arrows}
            play={play}
            badge={variation ? "" : verdict(i - 1)}
          />
          {player(flip)}
          <nav className="transport">
            <button onClick={() => turn(!flip)}>Flip</button>
            <button onClick={() => navigate(0)}>First</button>
            <button aria-label="Previous move" onClick={() => step(-1)}>
              ←
            </button>
            <button aria-label="Next move" onClick={() => step(1)}>
              →
            </button>
            <button onClick={() => navigate(moves.length)}>Last</button>
            <button
              disabled={
                variation
                  ? variation.cursor === variation.path.length
                  : i === moves.length
              }
              onClick={() => {
                show(false);
                autoplay(!auto);
              }}
            >
              {auto ? "Pause" : "Play"}
            </button>
            <button aria-pressed={arrows} onClick={() => toggle(!arrows)}>
              Arrow {arrows ? "on" : "off"}
            </button>
          </nav>
          {variation ? (
            <nav className="branchBar">
              <button disabled={!variation.cursor} onClick={() => step(-1)}>
                Undo
              </button>
              <button
                disabled={variation.cursor === variation.path.length}
                onClick={() => step(1)}
              >
                Redo
              </button>
              <button className="primary" onClick={() => branch(null)}>
                Return to game
              </button>
            </nav>
          ) : (
            <div className="tip">
              Move any legal piece to explore a variation · ← → step through the
              game
            </div>
          )}
        </section>
        <aside>
          <div className="panelTitle">
            <h2>{variation ? "Explore a line" : "Game review"}</h2>
            <small>{result}</small>
          </div>

          <div className="row">
            <small>STOCKFISH 18 {busy ? " · " + busy + " CPU" : ""}</small>
            <select
              aria-label="Analysis depth"
              disabled={!!busy}
              value={depth}
              onChange={(e) => choose(+e.target.value)}
            >
              {[9, 14, 18, 22].map((d) => (
                <option key={d} value={d}>
                  Depth {d}
                </option>
              ))}
            </select>
            <button
              className="primary"
              onClick={() => (busy ? stop() : review(game))}
            >
              {status}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {complete && (
            <nav>
              <button
                className={summary && !variation ? "active" : ""}
                onClick={() => {
                  branch(null);
                  show(true);
                }}
              >
                Summary
              </button>
              <button
                className={!summary && !variation ? "active" : ""}
                onClick={() => {
                  branch(null);
                  show(false);
                }}
              >
                Moves
              </button>
            </nav>
          )}
          {variation ? (
            <article className="lab">
              <small>
                VARIATION · FROM POSITION {variation.root}{" "}
                {s[variation.root] ? " · " + label(s[variation.root]) : ""}
              </small>
              <h2>
                {path.at(-1)?.san ||
                  (evaluation?.line[0]
                    ? "Best move · " + evaluation.line[0]
                    : "Choose a move")}{" "}
                <em>{evaluation ? label(evaluation) : "…"}</em>
              </h2>
              <div className="sequence">
                {variation.path.map((x, k) => (
                  <button
                    key={k}
                    className={variation.cursor === k + 1 ? "active" : ""}
                    onClick={() => branch({ ...variation, cursor: k + 1 })}
                  >
                    {x.san}
                  </button>
                ))}
              </div>
              {path.length > 0 && (
                <Coach
                  move={path.at(-1)!}
                  a={path.length === 1 ? s[variation.root] : undefined}
                  b={evaluation}
                  grade=""
                />
              )}
              {analysis.error && <p role="alert">{analysis.error}</p>}
              {evaluation ? (
                <>
                  <small>
                    STOCKFISH · D{evaluation.depth} · WHITE PERSPECTIVE
                  </small>
                  <p>{evaluation.line.join(" ") || "Game over"}</p>
                  {evaluation.line.length > 0 && (
                    <button
                      onClick={() =>
                        variation.path[variation.cursor]?.san ===
                        evaluation.line[0]
                          ? step(1)
                          : play(new Chess(currentFen).move(evaluation.line[0]))
                      }
                    >
                      Play best move · {evaluation.line[0]}
                    </button>
                  )}
                </>
              ) : (
                <p>
                  {path.length
                    ? "Evaluating your line…"
                    : "Select a piece and try a different move."}
                </p>
              )}
              {variation.root === i - 1 && b && (
                <p>
                  In the game · {m.san} {label(b)}
                </p>
              )}
            </article>
          ) : complete && summary ? (
            <>
              <button
                className="start"
                onClick={() => {
                  setTour([]);
                  navigate(1);
                }}
              >
                Start review　 →
              </button>
              <Report
                moves={moves}
                s={s}
                names={[white, black]}
                headers={headers}
                title={headers.Opening || book.name || headers.ECO || ""}
                depth={game.depth}
                profile={profile}
                verdict={verdict}
                select={(list) => {
                  setTour(list);
                  jump(list[0]);
                  show(false);
                }}
              />
            </>
          ) : (
            <>
              {tour.length > 0 && (
                <nav>
                  <button
                    onClick={() =>
                      jump(
                        tour.filter((x) => x < i).at(-1) ??
                          tour[tour.length - 1],
                      )
                    }
                  >
                    ← Previous
                  </button>
                  <small>
                    {tour.includes(i) ? tour.indexOf(i) + 1 : "–"} /{" "}
                    {tour.length}
                  </small>
                  <button
                    onClick={() => jump(tour.find((x) => x > i) ?? tour[0])}
                  >
                    Next →
                  </button>
                  <button onClick={() => setTour([])}>Exit</button>
                </nav>
              )}
              <article>
                <small>
                  POSITION {i} / {moves.length}　·　{result}
                  {elapsed[i - 1]}
                </small>
                <h2>
                  {m?.san || "Starting position"}　
                  <span className={verdict(i - 1)}>
                    {i ? verdict(i - 1) : ""}
                  </span>{" "}
                  <em>{b && label(b)}</em>
                </h2>

                {m && a?.line[0] && (
                  <div className="bestChoice">
                    <div>
                      <small>BEST MOVE</small>
                      <b>
                        {a.line[0]}　{label(a)}
                      </b>
                    </div>
                    <button onClick={() => explore(i - 1, a.line, true)}>
                      Show on board
                    </button>
                  </div>
                )}
                {m ? (
                  <Coach move={m} a={a} b={b} grade={verdict(i - 1)} />
                ) : (
                  <p>Select a move or play a piece to explore the opening.</p>
                )}
                {m && (
                  <div className="actions">
                    <button onClick={() => explore(i - 1, [])}>
                      Try another move
                    </button>
                    {a?.line.length > 0 && (
                      <>
                        <button onClick={() => train(true)}>Retry move</button>
                        <button onClick={() => explore(i - 1, a.line)}>
                          Show best line
                        </button>
                      </>
                    )}
                  </div>
                )}
                {b && b.line.length > 0 && (
                  <>
                    <small>
                      {m ? "BEST REPLY" : "BEST MOVE"} · {b.line[0]} · D
                      {b.depth}
                    </small>
                    <button className="pv" onClick={() => explore(i, b.line)}>
                      {b.line.join(" ")}　→
                    </button>
                  </>
                )}
                {!b && (
                  <p>
                    {busy
                      ? "Evaluating positions…"
                      : "Analyze the game for engine alternatives."}
                  </p>
                )}
              </article>
            </>
          )}
          {s.length > 0 && (
            <svg
              viewBox="0 0 600 100"
              onClick={(e) => (
                show(false),
                jump(
                  Math.round(
                    ((e.clientX -
                      e.currentTarget.getBoundingClientRect().left) /
                      e.currentTarget.clientWidth) *
                      moves.length,
                  ),
                )
              )}
            >
              <path
                fill="#cadbd6"
                d={
                  "M0 100 " +
                  s
                    .map((x, j) => "L" + point(j) + " " + (100 - chance(x.cp)))
                    .join(" ") +
                  " L" +
                  point(s.length - 1) +
                  " 100Z"
                }
              />
              <path stroke="#849894" d="M0 50H600" />
              <path
                stroke="#ef986f"
                strokeWidth="4"
                d={"M" + point(i) + " 0v100"}
              />
            </svg>
          )}
          {!variation && !(complete && summary) && (
            <div className="moves">
              {moves.map((x, j) => (
                <button
                  key={j}
                  className={i === j + 1 ? "active" : ""}
                  onClick={() => jump(j + 1)}
                >
                  {x.before.split(" ")[5]}
                  {x.color === "w" ? ". " : "… "}
                  {x.san} <span className={verdict(j)}>{verdict(j)}</span>
                </button>
              ))}
            </div>
          )}
          {practice && m && a && (
            <Practice
              audio={audio}
              move={m}
              score={a}
              close={() => train(false)}
            />
          )}
          <small>
            {offline ? "Cached · reopen for offline analysis" : "Online mode"}
            　·　White perspective
          </small>
        </aside>
      </main>
      <dialog ref={dialog}>
        <button
          style={{ float: "right" }}
          onClick={() => dialog.current?.close()}
        >
          Close
        </button>
        <h2>Import game</h2>
        <select value={site} onChange={(e) => change(e.target.value)}>
          <option>Lichess</option>
          <option>Chess.com</option>
        </select>{" "}
        <input placeholder="Username" ref={user} />{" "}
        <button
          onClick={async () => {
            try {
              load(await recent(site, user.current!.value));
            } catch {
              warn("Import unavailable. Download the PGN and open it below.");
            }
          }}
        >
          Get latest
        </button>
        <p>Or open a PGN file</p>
        <input
          type="file"
          accept=".pgn,.txt"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) input.current!.value = await f.text();
          }}
        />
        <textarea ref={input} placeholder="Paste one PGN here" rows={8} />
        {error && <p>{error}</p>}
        <button className="primary" onClick={() => load(input.current!.value)}>
          Import & analyze
        </button>
      </dialog>
      <footer>
        Independent project · Unaffiliated with Chess.com or Lichess ·{" "}
        <a href="./notices.txt">Licenses & source</a>
      </footer>
    </>
  );
}
get(key)
  .catch(() => undefined)
  .then((saved) =>
    createRoot(document.getElementById("root")!).render(<App saved={saved} />),
  );
