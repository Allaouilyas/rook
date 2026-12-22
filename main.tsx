import { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Chess } from "chess.js";
import { Chessground } from "@lichess-org/chessground";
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
const demo =
  '[White "Paul Morphy"]\n[Black "Duke & Count"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0';
function parse(pgn: string) {
  const c = new Chess();
  c.loadPgn(pgn.trim());
  const moves = c.history({ verbose: true });
  if (!moves.length) throw Error("No moves");
  const h = c.getHeaders();
  return {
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
  const { moves, white, black, result, headers } = useMemo(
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
  const [i, jump] = useState(game.pgn === demo ? 31 : 1),
    [flip, turn] = useState(saved?.flip || false),
    [depth, choose] = useState(saved?.depth || 14);
  const [error, warn] = useState(""),
    [busy, run] = useState(0),
    [site, change] = useState("Lichess"),
    [offline, ready] = useState(false);
  const board = useRef<HTMLDivElement>(null),
    dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    user = useRef<HTMLInputElement>(null),
    job = useRef<AbortController | null>(null);
  const m = moves[i - 1],
    a = s[i - 1],
    b = s[i],
    fen = m?.after || moves[0].before;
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
  useEffect(() => {
    const cg = Chessground(board.current!, {
      fen,
      orientation: flip ? "black" : "white",
      viewOnly: true,
      lastMove: m ? [m.from, m.to] : undefined,
      check: m?.san.match(/[+#]/)
        ? m.color === "w"
          ? "black"
          : "white"
        : false,
    });
    if (b?.line.length) {
      const x = new Chess(fen).move(b.line[0]);
      cg.setAutoShapes([{ orig: x.from, dest: x.to, brush: "green" }]);
    }
    return () => cg.destroy();
  }, [fen, flip, b]);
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
      if (e.key === "ArrowLeft") jump(Math.max(0, i - 1));
      if (e.key === "ArrowRight") jump(Math.min(moves.length, i + 1));
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [i, moves]);
  function stop() {
    job.current?.abort();
    run(0);
  }
  async function review(g: Game) {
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
          <h3>{flip ? white : black}</h3>
          <div className="board" ref={board} />
          <h3>{flip ? black : white}</h3>
          <nav>
            <button onClick={() => turn(!flip)}>Flip</button>
            <button onClick={() => jump(0)}>First</button>
            <button onClick={() => jump(Math.max(0, i - 1))}>←</button>
            <button onClick={() => jump(Math.min(moves.length, i + 1))}>
              →
            </button>
            <button onClick={() => jump(moves.length)}>Last</button>
          </nav>
        </section>
        <aside>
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
                className={summary ? "active" : ""}
                onClick={() => show(true)}
              >
                Summary
              </button>
              <button
                className={!summary ? "active" : ""}
                onClick={() => show(false)}
              >
                Moves
              </button>
            </nav>
          )}
          {complete && summary ? (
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
                </small>
                <h2>
                  {m?.san || "Starting position"}　
                  <span className={verdict(i - 1)}>
                    {i ? verdict(i - 1) : ""}
                  </span>{" "}
                  <em>{b && label(b)}</em>
                </h2>
                {b ? (
                  <>
                    {m && (
                      <p>
                        {m.san.endsWith("#")
                          ? "Checkmate."
                          : (m.captured
                              ? "Captures a " +
                                {
                                  p: "pawn",
                                  n: "knight",
                                  b: "bishop",
                                  r: "rook",
                                  q: "queen",
                                  k: "king",
                                }[m.captured] +
                                " on " +
                                m.to +
                                ". "
                              : "") +
                            (m.san.endsWith("+") ? "Gives check. " : "") +
                            (verdict(i - 1) === "Brilliant"
                              ? "Offers material to a cheaper attacker while retaining the evaluation. "
                              : "") +
                            (a.line[0] === m.san
                              ? "Stockfish’s first choice."
                              : a.line[0]
                                ? "Stockfish preferred " +
                                  a.line.slice(0, 5).join(" ") +
                                  " (" +
                                  label(a) +
                                  ")."
                                : "")}
                      </p>
                    )}
                    <small>CONTINUATION · D{b.depth}</small>
                    <p>{b.line.join(" ") || "Game over"}</p>
                    {m && a?.line.length > 0 && (
                      <button onClick={() => train(true)}>
                        Retry move / Show line
                      </button>
                    )}
                  </>
                ) : (
                  <p>
                    {busy
                      ? "Evaluating positions on this device…"
                      : "Analyze the game to compare each move with Stockfish’s preferred line."}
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
          {!(complete && summary) && (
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
            <Practice move={m} score={a} close={() => train(false)} />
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
