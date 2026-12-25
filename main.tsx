import { createElement, useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Chess } from "chess.js";
import { Board, Coach, useLine, describe, ideaLines } from "./coach";
import type { Move } from "chess.js";
import "@lichess-org/chessground/assets/chessground.base.css";
import "@lichess-org/chessground/assets/chessground.cburnett.css";
import { get, setMany, getMany, delMany } from "idb-keyval";
import { playedScore, label } from "./engine";
import "./style.css";
import { Account, Report, Practice, poolFor, type Profile } from "./report";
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
    const r = await fetch(url, {
      cache: "no-cache",
      signal: AbortSignal.timeout(20000),
    });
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
import {
  sourceId,
  missingStarts,
  assess,
  Game as GameType,
  defaults,
  identify,
  opening,
  restore,
  enrich,
  grades,
  material,
  type Options,
} from "./library";
import { Collection, Graph, Settings, Recommendations } from "./desk";
import {
  Profiles,
  type Link,
  matches,
  source,
  keyOf,
  finished,
} from "./profiles";
import { useMonitor, automatic } from "./monitor";
import { search, version } from "./search";
import "./workbench.css";
import "./release.css";
type Game = GameType;
const example: Game = {
  pgn: demo,
  title: "Opera Game · 1858",
  s: [],
  depth: 14,
};
function make(pgn: string): Game {
  const { moves, players, id, date } = identify(pgn),
    c = new Chess();
  c.loadPgn(pgn);
  const h = c.getHeaders();
  return {
    pgn,
    site: source(pgn),
    result: h.Result,
    id,
    players,
    date,
    speed: poolFor(h.TimeControl || ""),
    book: opening(moves).name,
    title: players.join(" vs "),
    s: [],
    depth: 14,
    updated: Date.now(),
  };
}

const key = "rook1" + location.pathname;
function App({
  saved,
}: {
  saved?: {
    games: Game[];
    depth: number;
    flip: boolean;
    spectator?: boolean;
    excluded?: string[];
    links?: Link[];
    activeId?: string;
    paused?: boolean;
    profile?: Profile;
    options?: Options;
    overview?: boolean;
    storageError?: boolean;
  };
}) {
  const [games, save] = useState<Game[]>(saved?.games ?? [make(demo)]);
  const game = games[0] || example,
    s = game.s;
  const [options, configure] = useState(saved?.options || defaults);
  const [page, visit] = useState(games.length ? "Review" : "Library"),
    [prefs, settings] = useState(false),
    [focus, hide] = useState(false),
    [full, expand] = useState(false),
    [stage, progress] = useState(""),
    [activePly, calculating] = useState(0),
    [side, sideFilter] = useState("Both"),
    [kind, category] = useState("Critical");
  const swipe = useRef<[number, number] | null>(null);
  const [message, notify] = useState(
    saved?.storageError
      ? "Storage unavailable. Export a backup before closing."
      : "",
  );
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(""), 3500);
    return () => clearTimeout(timer);
  }, [message]);
  const [saveState, stamp] = useState(
    saved?.storageError ? "Unsaved" : "Saving…",
  );
  const [sheet, openSheet] = useState(false);

  const { moves, white, black, result, headers, clocks, elapsed } = useMemo(
    () => parse(game.pgn),
    [game.pgn],
  );
  const [profile, saveProfile] = useState<Profile>(
    saved?.profile || { name: "", ratings: {} },
  );
  const [excluded, exclude] = useState<string[]>(saved?.excluded ?? []);
  const [links, setLinks] = useState<Link[]>(
    () =>
      saved?.links ?? [
        ...(profile.name
          ? [
              {
                site: "Chess.com" as const,
                name: profile.name,
                auto: false,
                since: Date.now(),
              },
            ]
          : []),
        ...(options.lichess
          ? [
              {
                site: "Lichess" as const,
                name: options.lichess,
                auto: false,
                since: Date.now(),
              },
            ]
          : []),
      ],
  );
  const [activeId, chooseId] = useState(
    saved?.activeId ?? (links.length ? keyOf(links[0]) : ""),
  );
  const active = links.find((p) => keyOf(p) === activeId);
  const ownerName =
    (active && matches(game, active)
      ? active
      : links.find((p) => matches(game, p))
    )?.name ?? options.player.toLowerCase();
  const reviewProfile =
    game.site !== "Lichess" && profile.name === ownerName
      ? profile
      : { name: ownerName, ratings: {} };
  const [paused, pause] = useState(saved?.paused ?? false),
    [accounts, manage] = useState(false);
  function linkStats(p: Profile) {
    saveProfile(p);
    if (!p.name) {
      setLinks((old) =>
        old.filter((p) => p.site !== "Chess.com" || p.name !== profile.name),
      );
      if (active?.site === "Chess.com" && active.name === profile.name)
        chooseId("");
      return;
    }
    const next: Link = {
      site: "Chess.com",
      name: p.name,
      auto: false,
      since: Date.now(),
    };
    setLinks((old) =>
      old.some((x) => keyOf(x) === keyOf(next)) ? old : [...old, next],
    );
    chooseId(keyOf(next));
  }
  const [updated, refresh] = useState(false);
  useEffect(() => {
    if (!navigator.serviceWorker?.controller) return;
    const changed = () => refresh(true);
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    return () =>
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
  }, []);
  const [summary, show] = useState(saved?.overview ?? !!game.checked),
    [tour, setTour] = useState<number[]>([]),
    [practice, train] = useState(false);
  const book = useMemo(() => opening(moves), [moves]);
  const complete = s.length === moves.length + 1;
  const [i, setPosition] = useState(game.at ?? (game.pgn === demo ? 31 : 1)),
    [flip, turn] = useState(saved?.flip || false),
    [depth, choose] = useState(saved?.depth || 18);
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
  const notes = useMemo(
    () => game.notes ?? enrich(game, moves, book).notes,
    [game.notes, s, moves],
  );
  const verdict = (j: number) => notes[j]?.grade || "";
  const lastSaved = useRef<Game[]>([]);
  const libraryGames = useMemo(
    () => games.map((g, k) => (k === 0 && g.at !== i ? { ...g, at: i } : g)),
    [games, i],
  );
  useEffect(() => {
    if (saved?.storageError || saved?.spectator) return;
    const data = libraryGames;
    const ids = data.map((g) => key + ":game:" + g.id);
    const changes: [IDBValidKey, unknown][] = [
      [
        key + ":index",
        {
          ids,
          depth,
          flip,
          profile,
          options,
          links,
          activeId,
          paused,
          excluded,
          overview: summary,
        },
      ],
    ];
    data.forEach((g, k) => {
      if (lastSaved.current[k] !== g) changes.push([ids[k], g]);
    });
    const removed = lastSaved.current
      .filter((g) => !games.some((x) => x.id === g.id))
      .map((g) => key + ":game:" + g.id);
    let current = true;
    stamp("Saving…");
    Promise.all([
      setMany(changes),
      removed.length ? delMany(removed) : undefined,
    ])
      .then(() => {
        if (current) {
          lastSaved.current = data;
          stamp("✓ Saved");
        }
      })
      .catch(() => {
        if (!current) return;
        stamp("Unsaved");
        lastSaved.current = [];
        notify("Storage failed. Export a backup from Library.");
      });
    return () => {
      current = false;
    };
  }, [
    games,
    i,
    depth,
    flip,
    profile,
    options,
    summary,
    links,
    activeId,
    paused,
    excluded,
  ]);
  function patch(x: Partial<Game>) {
    save((old) => old.map((g) => (g.id === game.id ? { ...g, ...x } : g)));
  }
  function mark() {
    const marks = game.marks || [];
    patch({
      marks: marks.includes(i) ? marks.filter((n) => n !== i) : [...marks, i],
    });
  }

  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .register("./sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(async ({ active }) => {
          const ok = await new Promise<boolean>((resolve) => {
            const channel = new MessageChannel();
            const timer = setTimeout(() => {
              channel.port1.close();
              resolve(false);
            }, 120000);
            channel.port1.onmessage = (e) => {
              clearTimeout(timer);
              channel.port1.close();
              resolve(e.data === true);
            };
            active?.postMessage("verify", [channel.port2]);
          });
          if (ok) {
            ready(true);
            return;
          }
          warn(
            "Offline files unavailable. Keep this tab online while reviewing.",
          );
        })
        .catch(() => warn("Offline cache unavailable."));
  }, []);

  type Branch = {
    alternatives?: Move[][];
    root: number;
    path: Move[];
    cursor: number;
  };
  const [variation, branch] = useState<Branch | null>(null);
  const arrows =
    options.arrows &&
    (options.mode === "Always visible" || !!variation) &&
    !focus;
  const [auto, autoplay] = useState(false);
  useEffect(() => {
    if (!auto || page !== "Review" || summary) return;
    if (
      (variation
        ? variation.cursor >= variation.path.length
        : i >= moves.length) ||
      practice
    ) {
      autoplay(false);
      return;
    }
    const timer = setTimeout(() => step(1), options.speed);
    return () => clearTimeout(timer);
  }, [auto, variation, i, moves, practice, summary, page, options.speed]);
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
  const analysis = useLine(focus || !path.length ? [] : history, depth);
  const [showIdeas, draw] = useState(false),
    [more, expandCoach] = useState(false);
  const attempted =
    analysis.score && analysis.before && history.length
      ? assess(
          [history.at(-1)!],
          [analysis.before, analysis.score],
          0,
          opening(history).count === history.length ? 1 : 0,
        )
      : undefined;

  const current = variation ? path.at(-1) || moves[variation.root - 1] : m;
  const evaluation = variation
    ? path.length
      ? analysis.score
      : s[variation.root]
    : b;
  const idea = useMemo(
    () =>
      current && !focus && !practice ? ideaLines(current, evaluation) : [],
    [current, evaluation, focus, practice],
  );
  const ideaButton = idea.length ? (
    <button aria-pressed={showIdeas} onClick={() => draw(!showIdeas)}>
      {showIdeas ? "Hide idea" : "Show idea"}
    </button>
  ) : null;
  const original =
    variation && path.length === 1 ? s[variation.root + 1] : undefined;
  const delta =
    original &&
    evaluation &&
    current &&
    !original.mate &&
    !evaluation.mate &&
    Math.abs(original.cp) < 10000 &&
    Math.abs(evaluation.cp) < 10000
      ? ((current.color === "w" ? 1 : -1) * (evaluation.cp - original.cp)) / 100
      : undefined;
  useEffect(() => {
    draw(false);
    expandCoach(false);
  }, [current, focus]);
  const currentFen = current?.after || moves[0].before;
  const balance = useMemo(() => material(currentFen), [currentFen]);
  const [replay, setReplay] = useState<number | null>(null);
  const previous = useRef(current);
  useEffect(() => {
    if (
      current &&
      previous.current !== current &&
      audio &&
      (replay === null || replay === i)
    )
      sound(current);
    previous.current = current;
  }, [current, audio]);

  function keyMoment(target: number) {
    autoplay(false);
    if (replay !== null) {
      navigate(replay);
      return;
    }
    if (
      target <= i + 1 ||
      variation ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      navigate(target);
      return;
    }
    show(false);
    setReplay(target);
  }
  useEffect(() => {
    if (replay === null) return;
    if (
      page !== "Review" ||
      summary ||
      variation ||
      focus ||
      practice ||
      auto ||
      i >= replay
    ) {
      setReplay(null);
      return;
    }
    const timer = setTimeout(() => setPosition(i + 1), 165);
    return () => clearTimeout(timer);
  }, [replay, i, page, summary, variation, focus, practice, auto]);
  function jump(index: number) {
    setReplay(null);
    branch(null);
    setPosition(index);
  }
  function navigate(index: number) {
    jump(index);
    show(false);
  }
  function play(move: Move) {
    if (variation && variation.path[variation.cursor]?.lan === move.lan) {
      autoplay(false);
      step(1);
      return;
    }
    autoplay(false);
    show(false);
    branch({
      root: variation?.root ?? i,
      alternatives:
        variation && variation.cursor < variation.path.length
          ? [variation.path, ...(variation.alternatives || [])].slice(0, 16)
          : variation?.alternatives,
      path: [...path, move],
      cursor: path.length + 1,
    });
  }
  function explore(root: number, line: string[], preview = false) {
    autoplay(false);
    const c = new Chess(moves[root - 1]?.after || moves[0].before);
    const path = line.map((san) => c.move(san));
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
    const name = blackSide ? black : white,
      rating = blackSide ? headers.BlackElo : headers.WhiteElo;
    const idx = variation?.root ?? i;
    const color = blackSide ? "b" : "w";
    const lastIndex = moves[idx - 1]?.color === color ? idx - 1 : idx - 2;
    const captured = [...moves.slice(0, idx), ...path]
      .filter((x) => x.color === color && x.captured)
      .map((x) => x.captured!)
      .sort((a, b) => "qrbnp".indexOf(a) - "qrbnp".indexOf(b));
    const plus = balance * (blackSide ? -1 : 1);

    return (
      <div className="player">
        <i className={blackSide ? "darkPiece" : ""}>{blackSide ? "♚" : "♔"}</i>
        <b>{name}</b>
        {Number(rating) > 0 && <small>{rating}</small>}
        <div
          className="captures cg-wrap"
          aria-label={captured.length + " captured"}
        >
          {captured.map((t, k) =>
            createElement("piece", {
              key: k,
              className:
                {
                  q: "queen",
                  r: "rook",
                  b: "bishop",
                  n: "knight",
                  p: "pawn",
                  k: "king",
                }[t] +
                " " +
                (blackSide ? "white" : "black"),
            }),
          )}
          {plus > 0 && <b>+{plus}</b>}
        </div>
        {clocks[lastIndex] && (
          <b className="clock">
            {clocks[lastIndex]?.replace(/^0:/, "").split(".")[0]}
          </b>
        )}
        <small>
          {!current?.san.endsWith("#") &&
          (variation || i !== moves.length) &&
          currentFen.split(" ")[1] === (blackSide ? "b" : "w")
            ? "● To move"
            : ""}
        </small>
      </div>
    );
  }

  useEffect(() => {
    const el = document.querySelector<HTMLElement>(".moves .active"),
      parent = el?.parentElement;
    if (el && parent) {
      const offset =
        el.getBoundingClientRect().top - parent.getBoundingClientRect().top;
      if (offset < 0 || offset + el.offsetHeight > parent.clientHeight)
        parent.scrollTop += offset - parent.clientHeight / 2;
    }

    function keydown(e: KeyboardEvent) {
      if (
        document.querySelector("dialog[open]") ||
        page !== "Review" ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") expand(false);
      if (e.key === "f") turn(!flip);
      if (e.key === "z") hide(!focus);
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [i, moves, variation, summary, page, flip, focus]);
  function stop() {
    autoplay(false);
    job.current?.abort();
    run(0);
    progress("");
  }

  function select(g: Game, at?: number, puzzle = false, line?: string[]) {
    if (g.id !== game.id) stop();
    else autoplay(false);
    const owner =
      active && matches(g, active) ? active : links.find((p) => matches(g, p));
    if (owner) turn(g.players?.[1]?.toLowerCase() === owner.name.toLowerCase());
    visit("Review");
    hide(false);
    setTour([]);
    save((old) => [
      { ...g, arrival: undefined, queued: undefined },
      ...old
        .filter((x) => x.id !== g.id)
        .map((x) => (x.id === game.id ? { ...x, at: i } : x)),
    ]);
    jump(at ?? (g.id === game.id ? i : (g.at ?? 1)));
    show(at === undefined && !!g.checked);
    if (line) {
      const p = parse(g.pgn),
        root = at || 0,
        c = new Chess(p.moves[root - 1]?.after || p.moves[0].before);
      branch({
        root,
        path: line.map((san) => c.move(san)),
        cursor: line.length,
      });
    }
    train(puzzle);
  }
  async function review(g: Game, only?: number, force = false) {
    stop();
    warn("");
    progress("Preparing");
    calculating(0);
    run(1);
    const ctrl = (job.current = new AbortController());
    const list = parse(g.pgn).moves,
      info = opening(list);
    const target =
      only === undefined
        ? Math.max(depth, g.s.length ? g.depth : 0)
        : Math.max(
            depth,
            (g.s[only]?.requested ?? g.s[only]?.depth ?? depth) + 2,
          );
    function commit(scores: Game["s"], done: boolean) {
      save((old) =>
        old.map((row) =>
          row.id === g.id
            ? enrich(
                {
                  ...row,
                  s: scores,
                  updated: Date.now(),
                  engine: version,
                  depth: only === undefined ? target : row.depth,
                  checked: only === undefined ? done : row.checked,
                },
                list,
                info,
              )
            : row,
        ),
      );
    }
    try {
      let previous = g.s;
      if (only === undefined && !g.s.length && target >= 12) {
        previous = await search(
          list,
          8,
          ctrl.signal,
          (partial, n, label, active) => {
            if (ctrl.signal.aborted) return;
            run(n);
            progress("Preview · " + label);
            if (active !== undefined) calculating(active);
            else if (partial.length) commit(partial, false);
          },
          [],
          undefined,
          false,
          false,
          options.cloudPreview,
        );
        if (ctrl.signal.aborted) return;
      }
      const scores = await search(
        list,
        target,
        ctrl.signal,
        (scores, n, label, active) => {
          if (ctrl.signal.aborted) return;
          run(n);
          progress(label);
          if (active !== undefined) {
            calculating(active);
            return;
          }
          if (label !== "Preparing") commit(scores, false);
        },
        previous,
        only,
        force,
      );
      if (!ctrl.signal.aborted) {
        commit(scores, true);
        if (only === undefined) {
          if (
            document.hidden &&
            "Notification" in window &&
            Notification.permission === "granted" &&
            alerts
          )
            try {
              new Notification("Rook · Review ready");
            } catch {}
        }
      }
    } catch (e) {
      if (!ctrl.signal.aborted) warn(String(e));
    } finally {
      if (!ctrl.signal.aborted) {
        run(0);
        progress("");
      }
    }
  }
  function load(pgn: string) {
    try {
      if (!finished(pgn)) throw Error();
      const g = make(pgn),
        known = games.find((x) => x.id === g.id);
      dialog.current?.close();
      warn("");

      select(known || g);
      if (!known) review(g);
      else if (!known.checked)
        notify("Saved checkpoint opened. Choose Resume to continue.");
    } catch {
      warn(
        "Import a finished standard game with a final Result and matching PGN ending.",
      );
    }
  }
  const [alerts, setAlerts] = useState(false);
  const {
    status: monitor,
    seconds,
    check,
  } = useMonitor(
    links,
    paused || !!saved?.spectator,
    (rows, p) => {
      const incoming: Game[] = [];
      for (const row of rows) {
        try {
          if (games.some((g) => g.pgn === row)) continue;
          const g = make(row);
          if (!excluded.includes(g.id!) && matches(g, p))
            incoming.push({
              ...g,
              site: p.site,
              arrival: "new",
              queued: keyOf(p),
            });
        } catch {}
      }
      if (incoming.length)
        save((old) => {
          const ids = new Set(old.map((g) => g.id));
          const extra = incoming.filter((g) => {
            if (ids.has(g.id)) return false;
            ids.add(g.id);
            return true;
          });
          return extra.length ? [...old, ...extra] : old;
        });
    },
    (archive, p) => {
      const starts = missingStarts(
        games.filter((g) => matches(g, p)),
        archive,
      );
      if (starts.size)
        save((old) =>
          old.map((g) =>
            g.id && starts.has(g.id)
              ? { ...g, startedUTC: starts.get(g.id) }
              : g,
          ),
        );
    },
  );
  const queued = games.find(
    (g) => g.queued && links.some((p) => p.auto && keyOf(p) === g.queued),
  );
  const [background, describeJob] = useState("");
  const pending = games.filter((g) => g.arrival === "new");
  const found = pending[0];
  const monitoring = links.some((p) => p.auto) && !saved?.spectator;
  const checking = monitor.startsWith("Checking");
  const healthy = monitor.startsWith("Waiting for finished");
  const monitorLabel = paused
    ? "Paused"
    : checking
      ? "Checking…"
      : healthy
        ? "Next check " + (seconds ?? 0) + "s"
        : monitor.startsWith("Offline")
          ? "Offline"
          : seconds !== null
            ? "Retry " + seconds + "s"
            : "Connecting…";
  useEffect(() => {
    if (!queued || paused || saved?.spectator || busy) {
      describeJob("");
      return;
    }
    const ctrl = new AbortController(),
      list = parse(queued.pgn).moves;
    const id = queued.id;
    const update = (_: Game["s"], n: number, label: string) => {
      if (!ctrl.signal.aborted) describeJob(label);
    };
    async function analyze() {
      try {
        describeJob("Preparing Stockfish");
        let scores = queued!.s;
        if (depth >= 12 && !scores.length) {
          scores = await automatic.search(
            list,
            8,
            ctrl.signal,
            update,
            [],
            undefined,
            false,
            false,
            options.cloudPreview,
          );
          if (ctrl.signal.aborted) return;
          const preview = enrich(
            {
              ...queued!,
              s: scores,
              depth: 8,
              engine: version,
              checked: false,
            },
            list,
          );
          save((old) =>
            old.map((g) =>
              g.id === id && g.queued
                ? {
                    ...g,
                    s: preview.s,
                    notes: preview.notes,
                    accuracy: preview.accuracy,
                    depth: 8,
                    engine: version,
                  }
                : g,
            ),
          );
        }
        scores = await automatic.search(
          list,
          depth,
          ctrl.signal,
          update,
          scores,
        );
        if (ctrl.signal.aborted) return;
        const result = enrich(
          { ...queued!, s: scores, depth, engine: version, checked: true },
          list,
        );
        save((old) =>
          old.map((g) =>
            g.id === id && g.queued
              ? {
                  ...g,
                  s: result.s,
                  notes: result.notes,
                  accuracy: result.accuracy,
                  depth,
                  engine: version,
                  checked: true,
                  queued: undefined,
                  updated: Date.now(),
                }
              : g,
          ),
        );
        if (
          alerts &&
          document.hidden &&
          "Notification" in window &&
          Notification.permission === "granted"
        )
          try {
            new Notification("Rook · Review ready", { body: queued!.title });
          } catch {}
      } catch {
        if (!ctrl.signal.aborted) {
          save((old) =>
            old.map((g) => (g.id === id ? { ...g, queued: undefined } : g)),
          );
          notify("Background review interrupted. Resume from Library.");
        }
      }
    }
    void analyze();
    return () => ctrl.abort();
  }, [queued?.id, paused, busy > 0, depth]);
  const prompt =
    found && !saved?.spectator ? (
      <div className="arrival">
        <div>
          <strong>
            {pending.length > 1
              ? pending.length + " games found"
              : "Game found"}{" "}
            · {found.title}
          </strong>
          <small role="status">
            {found.checked
              ? "Review ready"
              : found.id === queued?.id && background
                ? "Analyzing · " + background
                : found.queued
                  ? "Queued for analysis"
                  : "Saved · analysis interrupted"}
          </small>
        </div>
        <button
          className="primary"
          disabled={!!busy}
          title={
            busy ? "Finish or stop your current analysis first" : undefined
          }
          onClick={() => {
            select(found);
            if (!found.checked) {
              show(true);
              void review(found);
            }
          }}
        >
          Review now
        </button>
        <button
          onClick={() => {
            save((old) =>
              old.map((g) =>
                g.id === found.id ? { ...g, arrival: "later" } : g,
              ),
            );
            notify("Saved to Library · Your current game is unchanged");
          }}
        >
          Later
        </button>
      </div>
    ) : null;
  useEffect(() => {
    document.title = found
      ? found.checked
        ? "Rook · New review ready"
        : "Rook · Game found"
      : busy
        ? "Rook · " + stage
        : queued
          ? "Rook · Analyzing game"
          : monitoring
            ? "Rook · " +
              (checking ? "Checking" : paused ? "Paused" : "Monitoring")
            : game.checked
              ? "Rook · Review ready"
              : "Rook · Chess studio";
  }, [found, busy, stage, queued, monitoring, checking, paused, game.checked]);
  const status = busy
    ? "Stop"
    : !s.length
      ? "Analyze game"
      : !game.checked
        ? "Resume"
        : depth > game.depth
          ? "Upgrade"
          : "Reanalyze";
  const overview = summary && !focus;
  const selected = notes.flatMap((x, j) =>
    (side === "Both" || moves[j].color === side[0].toLowerCase()) &&
    (kind === "All" ||
      (kind === "Critical"
        ? x.drop >= 5 || ["Great", "Brilliant"].includes(x.grade)
        : kind === x.grade))
      ? [j + 1]
      : [],
  );
  function switchPage(p: string) {
    openSheet(false);
    if (p !== "Review") expand(false);
    autoplay(false);
    visit(p);
  }
  const imported = () => {
    warn("");
    dialog.current?.showModal();
  };

  return (
    <div
      className={
        "work " +
        options.theme +
        " " +
        options.board +
        (full ? " full" : "") +
        (focus || !options.bar ? " noMeter" : "")
      }
      style={{ "--size": options.size + "%" } as React.CSSProperties}
    >
      <header>
        <strong>
          ♜ Rook<sup>2.0</sup>
        </strong>
        <div className="mobileTitle">
          <b>{page === "Review" ? "Game Review" : page}</b>
          <small>
            {page === "Review"
              ? [game.speed, headers.TimeControl, result]
                  .filter((x) => x && x !== "?")
                  .join(" · ")
              : "Rook Chess Studio"}
          </small>
        </div>
        <small
          className="saveState"
          title="Saved automatically in this browser"
        >
          {saved?.spectator ? "View only" : saveState}
        </small>
        <nav>
          {["Review", "Library", "Training", "Progress"].map((p) => (
            <button
              key={p}
              disabled={p === "Review" && !games.length}
              aria-pressed={page === p}
              onClick={() => switchPage(p)}
            >
              <svg
                className="navIcon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path
                  d={
                    (
                      {
                        Review:
                          "M4 4h16v16H4z M4 12h16M12 4v16 M4 4h8v8H4z M12 12h8v8h-8z",
                        Library:
                          "M3 4h4v16H3z M10 4h3v16h-3z M15 5l3-1 4 15-3 1z",
                        Training:
                          "M4 5h5a3 3 0 1 1 6 0h5v5a3 3 0 1 0 0 6v4H4v-5a3 3 0 1 1 0-6z",
                        Progress: "M3 3v18h18M7 16l4-6 4 2 6-8M16 4h5v5",
                      } as Record<string, string>
                    )[p]
                  }
                />
              </svg>
              {p}
            </button>
          ))}
        </nav>
        <button
          className="picker"
          aria-label="Profiles"
          title={monitor}
          onClick={() => manage(true)}
        >
          <span>{active?.name || "Profiles"}</span>{" "}
          {monitoring ? (
            <small className="nextCheck">
              {queued && background ? "Analyzing…" : monitorLabel}
            </small>
          ) : (
            "♙⌄"
          )}
        </button>
        <button aria-label="Preferences" onClick={() => settings(true)}>
          ⚙
        </button>
        <button className="primary" onClick={imported}>
          ＋ Import
        </button>
      </header>
      {saved?.spectator && (
        <p role="alert">
          Another Rook tab owns this library. Changes here are temporary. Close
          the other tab and reload to save here.
        </p>
      )}
      {message && (
        <button className="notice" onClick={() => notify("")}>
          {message} ×
        </button>
      )}
      {accounts && (
        <Profiles
          links={links}
          active={activeId}
          update={(next) => {
            setLinks(next);
            if (
              profile.name &&
              !next.some(
                (p) => p.site === "Chess.com" && p.name === profile.name,
              )
            )
              saveProfile({ name: "", ratings: {} });
          }}
          choose={chooseId}
          pause={() => pause(!paused)}
          paused={paused}
          status={
            monitor +
            (seconds !== null ? " · Next check in " + seconds + "s" : "")
          }
          check={monitoring && !paused ? check : undefined}
          checking={checking}
          latest={async (p) => {
            const row = await recent(p.site, p.name);
            if (!finished(row, p.name)) throw Error();
            chooseId(keyOf(p));
            load(row);
          }}
          close={() => manage(false)}
        />
      )}
      {prefs && (
        <Settings
          value={options}
          onChange={configure}
          close={() => settings(false)}
        />
      )}
      <div className={"utilities " + (page === "Library" ? "open" : "")}>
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
        <button onClick={() => manage(true)}>Playing profiles</button>
        <Archive
          key={activeId}
          site={active?.site}
          name={active?.name ?? ""}
          open={load}
        />
        <small>{monitor}</small>
        {"Notification" in window && (
          <button
            aria-pressed={alerts}
            onClick={async () =>
              setAlerts(
                !alerts &&
                  (await Notification.requestPermission()) === "granted",
              )
            }
          >
            Review alerts {alerts ? "on" : "off"}
          </button>
        )}
        <Account
          profile={profile}
          save={linkStats}
          load={async (name) => load(await recent("Chess.com", name))}
        />
      </div>
      {page !== "Review" && prompt}
      {page !== "Review" ? (
        <Collection
          key={page + activeId}
          account={active}
          page={page}
          games={libraryGames}
          player={active?.name || options.player}
          select={select}
          save={(next) => {
            if (next[0]?.id !== game.id || next[0]?.s !== game.s) {
              stop();
              jump(next[0]?.at ?? 1);
              show(!!next[0]?.checked);
            }
            exclude((prev) => [
              ...new Set([
                ...prev,
                ...games
                  .filter((g) => !next.some((x) => x.id === g.id))
                  .map((g) => g.id!),
              ]),
            ]);
            save(next);
          }}
          importGame={imported}
        />
      ) : (
        <>
          <main>
            <nav className="tabs">
              <button
                disabled={focus}
                aria-pressed={overview}
                onClick={() => {
                  autoplay(false);
                  show(true);
                }}
              >
                Game overview
              </button>
              <button aria-pressed={!overview} onClick={() => show(false)}>
                Move review
              </button>
              <button
                aria-label="Focus"
                aria-pressed={focus}
                onClick={() => hide(!focus)}
              >
                Focus
              </button>
              <button aria-label="Full screen" onClick={() => expand(!full)}>
                {full ? "Exit" : "⛶"}
              </button>
            </nav>
            <section>
              {player(!flip)}

              <Board
                animateStep={replay !== null}
                fen={currentFen}
                last={current}
                flip={flip}
                score={focus ? undefined : evaluation}
                ideas={showIdeas ? idea : undefined}
                arrows={
                  arrows && !showIdeas && (replay === null || i === replay)
                }
                play={play}
                badge={
                  focus
                    ? ""
                    : variation
                      ? attempted?.grade ||
                        (!path.length ? verdict(variation.root - 1) : "")
                      : verdict(i - 1)
                }
              />
              {player(flip)}
            </section>
            <div className="timeline">
              {" "}
              <Graph
                moves={moves}
                notes={notes}
                total={moves.length}
                at={variation?.root ?? i}
                s={s}
                go={(j) => {
                  autoplay(false);
                  navigate(j);
                }}
                hide={focus || !options.bar}
                pending={!!busy && !complete}
              />
              <nav
                className="transport"
                onTouchStart={(e) => {
                  swipe.current = [e.touches[0].clientX, e.touches[0].clientY];
                }}
                onTouchEnd={(e) => {
                  const p = swipe.current,
                    t = e.changedTouches[0];
                  if (
                    p &&
                    Math.abs(p[0] - t.clientX) > 55 &&
                    Math.abs(p[1] - t.clientY) < 24
                  ) {
                    e.preventDefault();
                    step(p[0] > t.clientX ? 1 : -1);
                  }
                }}
              >
                <button
                  onClick={() => turn(!flip)}
                  aria-label="Flip"
                  title="Flip board"
                >
                  ⇅
                </button>
                <button
                  onClick={() =>
                    variation ? step(-variation.path.length) : navigate(0)
                  }
                  aria-label="First"
                  title="First"
                >
                  |‹
                </button>
                <button aria-label="Previous move" onClick={() => step(-1)}>
                  ←
                </button>
                <button
                  className="currentMove"
                  aria-label="Moves"
                  onClick={() => openSheet(true)}
                >
                  {current
                    ? current.before.split(" ")[5] +
                      (current.color === "w" ? ". " : "… ") +
                      current.san
                    : "Start"}
                  <small>
                    {variation
                      ? variation.cursor + " / " + variation.path.length
                      : i + " / " + moves.length}
                  </small>
                </button>
                <button aria-label="Next move" onClick={() => step(1)}>
                  →
                </button>
                <button
                  onClick={() =>
                    variation
                      ? step(variation.path.length)
                      : navigate(moves.length)
                  }
                  aria-label="Last"
                  title="Last"
                >
                  ›|
                </button>
                <button
                  aria-label={auto ? "Pause" : "Play"}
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
                  {auto ? "Ⅱ" : "▶"}
                </button>
                <button
                  aria-label="Bookmark position"
                  aria-pressed={!!game.marks?.includes(i)}
                  onClick={mark}
                >
                  {game.marks?.includes(i) ? "★" : "☆"}
                </button>
                <button
                  aria-label="Sound"
                  aria-pressed={audio}
                  onClick={() => {
                    if (!audio) {
                      unlock();
                      sound();
                    }
                    mute(!audio);
                    try {
                      localStorage.setItem(key + "audio", audio ? "off" : "on");
                    } catch {}
                  }}
                >
                  {audio ? "♪" : "Off"}
                </button>
              </nav>
              {variation ? (
                <nav className="branchBar">
                  <button
                    disabled={!variation.path.length}
                    onClick={() => {
                      const line = {
                        root: variation.root,
                        san: variation.path.map((x) => x.san),
                      };
                      patch({
                        lines: [
                          ...(game.lines || []).filter(
                            (x) => JSON.stringify(x) !== JSON.stringify(line),
                          ),
                          line,
                        ],
                      });
                      notify("Variation saved in Library");
                    }}
                  >
                    Save line
                  </button>
                  <button disabled={!variation.cursor} onClick={() => step(-1)}>
                    Undo
                  </button>
                  <button
                    disabled={variation.cursor === variation.path.length}
                    onClick={() => step(1)}
                  >
                    Redo
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      autoplay(false);
                      branch(null);
                    }}
                  >
                    Return to game
                  </button>
                </nav>
              ) : (
                <div className="tip">
                  Move any legal piece to explore a variation · ← → step through
                  the game
                </div>
              )}
            </div>
            <aside className={overview ? "overview" : "review"}>
              {prompt}
              {!!busy && (
                <Calculation
                  stage={stage}
                  moves={moves}
                  ply={activePly}
                  hiddenMove={focus}
                />
              )}
              {complete && !game.checked && !focus && (
                <small className="previewStatus">
                  Preview ·{" "}
                  {busy ? "Deep checks running" : "Resume for final grades"}
                  {s.some((x) => x.cloud) ? " · cloud assisted" : ""}
                </small>
              )}
              <div className="row engine">
                <small>{busy ? stage + " · " + busy + " CPU" : "SF 18"}</small>
                <select
                  aria-label="Analysis depth"
                  disabled={!!busy}
                  value={depth}
                  onChange={(e) => choose(+e.target.value)}
                >
                  {[
                    9,
                    14,
                    18,
                    22,
                    ...Array.from({ length: 19 }, (_, j) => j + 6).filter(
                      (x) => ![9, 14, 18, 22].includes(x),
                    ),
                  ].map((d) => (
                    <option key={d} value={d}>
                      {d === 9
                        ? "Quick"
                        : d === 14
                          ? "Standard"
                          : d === 18
                            ? "Deep"
                            : "Depth"}{" "}
                      {d}
                    </option>
                  ))}
                </select>
                <button
                  className="primary"
                  onClick={() =>
                    busy
                      ? stop()
                      : review(game, undefined, status === "Reanalyze")
                  }
                >
                  {status}
                </button>
              </div>
              {error && <p role="alert">{error}</p>}

              {!focus && !overview && !variation && (
                <details className="filterBar">
                  <summary>
                    Review filters · {kind} · {side} · {selected.length}
                  </summary>
                  <div className="smart">
                    <select
                      aria-label="Smart moves"
                      value={kind}
                      onChange={(e) => {
                        category(e.target.value);
                        setTour([]);
                      }}
                    >
                      {["Critical", "All", ...grades].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Smart side"
                      value={side}
                      onChange={(e) => {
                        sideFilter(e.target.value);
                        setTour([]);
                      }}
                    >
                      {["Both", "White", "Black"].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                    <button
                      disabled={!selected.length}
                      onClick={() => {
                        setTour(selected);
                        keyMoment(selected[0]);
                      }}
                    >
                      Review {selected.length}
                    </button>
                  </div>
                </details>
              )}
              {focus ? (
                <article>
                  <h3>Focus mode</h3>
                  <p>
                    Explore the board independently. Select Focus again to
                    restore feedback.
                  </p>
                </article>
              ) : overview && !complete ? (
                <article>
                  <h3>
                    {white} · {black}
                  </h3>
                  <p>
                    {book.name}　{result}　{headers.TimeControl}
                  </p>
                  <p>
                    {Math.max(0, s.length - 1)} of {moves.length} moves
                    reviewed.{" "}
                    {busy
                      ? "Switch to Move review to follow along."
                      : "Finish analysis for the full report."}
                  </p>
                  <button onClick={() => show(false)}>Follow moves</button>
                </article>
              ) : variation && !overview ? (
                <article
                  className="lab coachNote"
                  data-grade={attempted?.grade || ""}
                >
                  <small>
                    VARIATION · FROM POSITION {variation.root}
                    {analysis.preview ? " · PREVIEW" : ""}
                  </small>
                  <h2>
                    {path.at(-1)?.san ||
                      (evaluation?.line[0]
                        ? "Best move · " + evaluation.line[0]
                        : "Choose a move")}
                    {attempted && (
                      <span className={"compare " + attempted.grade}>
                        <b>{attempted.grade}</b>
                      </span>
                    )}
                    <em>{evaluation ? label(evaluation) : "…"}</em>
                  </h2>
                  {path.length > 0 && analysis.before && evaluation && (
                    <Comparison
                      move={path.at(-1)!}
                      a={analysis.before}
                      b={evaluation}
                      preview={!!analysis.preview}
                    />
                  )}
                  {path.length > 0 && (
                    <div className="insight">
                      <p>{describe(path.at(-1)!)}</p>
                    </div>
                  )}
                  {analysis.error && <p role="alert">{analysis.error}</p>}
                  {!evaluation && !analysis.error && (
                    <p>
                      {path.length
                        ? "Evaluating your line…"
                        : "Select a piece and try a different move."}
                    </p>
                  )}
                  <div className="lineTools">
                    {evaluation && (
                      <button
                        className="toggleAnalysis"
                        aria-expanded={more}
                        onClick={() => expandCoach(!more)}
                      >
                        {more ? "▾ Hide analysis" : "▸ Analysis"}
                      </button>
                    )}
                    {attempted && ideaButton}
                  </div>
                  {more && evaluation && (
                    <div className="insideAnalysis">
                      {attempted && (
                        <div>
                          From{" "}
                          {s[variation.root] ? label(s[variation.root]) : "–"} ·{" "}
                          {analysis.preview
                            ? "Provisional"
                            : "Depth " + analysis.score?.depth}{" "}
                          · {label(analysis.before!)} → {label(evaluation!)}
                          {original && variation && (
                            <p>
                              Played {moves[variation.root].san}{" "}
                              {label(original)}{" "}
                              {delta !== undefined &&
                                " · " +
                                  (delta > 0 ? "+" : "") +
                                  delta.toFixed(2) +
                                  " for " +
                                  (current?.color === "w" ? "White" : "Black")}
                            </p>
                          )}
                        </div>
                      )}
                      {path.length > 0 && (
                        <Coach
                          move={path.at(-1)!}
                          a={analysis.before}
                          b={evaluation}
                          grade={attempted?.grade || ""}
                        />
                      )}
                      <small>
                        STOCKFISH · D{evaluation.depth} · WHITE PERSPECTIVE
                      </small>
                      <p>{evaluation.line.join(" ") || "Game over"}</p>
                      {evaluation.line.length > 0 && (
                        <button
                          onClick={() =>
                            play(new Chess(currentFen).move(evaluation.line[0]))
                          }
                        >
                          Play best move · {evaluation.line[0]}
                        </button>
                      )}
                    </div>
                  )}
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
                  {(variation.alternatives?.length ?? 0) > 0 && (
                    <details className="otherLines">
                      <summary>
                        Other lines · {variation.alternatives!.length}
                      </summary>
                      {variation.alternatives!.map((line, j) => (
                        <button
                          key={j}
                          onClick={() => {
                            autoplay(false);
                            branch({
                              ...variation,
                              path: line,
                              cursor: line.length,
                              alternatives: [
                                variation.path,
                                ...variation.alternatives!.filter(
                                  (_, k) => k !== j,
                                ),
                              ],
                            });
                          }}
                        >
                          {line.map((m) => m.san).join(" ")}
                        </button>
                      ))}
                    </details>
                  )}
                </article>
              ) : complete && overview ? (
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
                  <div className="overviewNote">
                    {!game.checked && (
                      <p>Provisional results · verification pending</p>
                    )}
                    <Lessons
                      notes={notes}
                      moves={moves}
                      player={reviewProfile.name}
                      white={white}
                      black={black}
                      go={navigate}
                      elapsed={elapsed}
                    />
                    <small>
                      {result}　·　
                      {headers.TimeControl || game.speed || "Unspecified time"}
                      　·　{game.engine || version}
                    </small>
                    <p>
                      {book.count
                        ? "Opening database through " +
                          moves[book.count - 1].san +
                          " (ply " +
                          book.count +
                          "). "
                        : ""}
                      {notes.filter((x) => x.drop >= 10).length} moves lost at
                      least 10 estimated percentage points.
                    </p>
                    {notes
                      .map((n, k) => ({ ...n, k }))
                      .filter(
                        (x) =>
                          x.drop >= 5 ||
                          ["Great", "Brilliant"].includes(x.grade),
                      )
                      .sort((a, b) => b.drop - a.drop)
                      .slice(0, 4)
                      .map((x) => (
                        <button key={x.k} onClick={() => keyMoment(x.k + 1)}>
                          {moves[x.k].before.split(" ")[5]}
                          {moves[x.k].color === "w" ? ". " : "… "}
                          {moves[x.k].san} {x.grade}
                        </button>
                      ))}
                  </div>
                  <Report
                    moves={moves}
                    s={s}
                    names={[white, black]}
                    headers={headers}
                    title={headers.Opening || book.name || headers.ECO || ""}
                    depth={game.depth}
                    profile={reviewProfile}
                    verdict={verdict}
                    select={(list) => {
                      setTour(list);
                      keyMoment(list[0]);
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
                        onClick={() =>
                          keyMoment(tour.find((x) => x > i) ?? tour[0])
                        }
                      >
                        Next →
                      </button>
                      <button
                        onClick={() => {
                          setReplay(null);
                          setTour([]);
                        }}
                      >
                        Exit
                      </button>
                    </nav>
                  )}
                  <article className="explain">
                    <Recommendations
                      tone={verdict(i - 1)}
                      controls={
                        <>
                          {a && b && m && options.detail !== "Detailed" && (
                            <button onClick={() => expandCoach(!more)}>
                              {more ? "Less" : "Explain"}
                            </button>
                          )}
                          {ideaButton}
                          {selected.length > 0 ? (
                            <button
                              className="advance"
                              aria-label="Next key moment"
                              onClick={() =>
                                keyMoment(
                                  selected.find((j) => j > i) ?? selected[0],
                                )
                              }
                            >
                              {replay !== null ? "Skip ›" : "Next key ›"}
                            </button>
                          ) : (
                            i < moves.length && (
                              <button
                                className="advance"
                                onClick={() => navigate(i + 1)}
                              >
                                Next ›
                              </button>
                            )
                          )}
                        </>
                      }
                      key={
                        options.mode !== "Persistent"
                          ? game.id + "-" + i
                          : options.mode
                      }
                      move={m}
                      a={a}
                      b={b}
                      detail={options.detail}
                      mode={options.mode}
                      retry={() => train(true)}
                      explore={(before, line, preview) =>
                        explore(i - (before ? 1 : 0), line, preview)
                      }
                    >
                      <small>
                        {m?.color === "b" ? "BLACK" : "WHITE"} · {i} /{" "}
                        {moves.length}　·　{result}
                        {elapsed[i - 1]}
                      </small>
                      <h2>
                        {m
                          ? m.before.split(" ")[5] +
                            (m.color === "w" ? ". " : "… ") +
                            m.san
                          : "Starting position"}
                        　
                        <span className={verdict(i - 1)}>
                          {i ? verdict(i - 1) : ""}
                        </span>{" "}
                        {notes[i - 1]?.tricky && <small>Tricky</small>}
                        <em>{b && label(b)}</em>
                      </h2>

                      {m && a && b && (
                        <Comparison
                          move={m}
                          a={a}
                          b={b}
                          preview={!game.checked}
                        />
                      )}
                      {m ? (
                        <div className="insight">
                          <p>{notes[i - 1]?.text || describe(m)}</p>
                          {(more || options.detail === "Detailed") && (
                            <p>{notes[i - 1]?.reason}</p>
                          )}
                          {(more || options.detail === "Detailed") &&
                            a &&
                            b &&
                            a.line[0] &&
                            a.line[0] !== m.san && (
                              <p>
                                <b>Better · {a.line[0]}</b>{" "}
                                {describe(new Chess(m.before).move(a.line[0]))}{" "}
                                {b.line[0] &&
                                  "After " +
                                    m.san +
                                    ", " +
                                    b.line.slice(0, 4).join(" ") +
                                    " is one likely continuation."}
                              </p>
                            )}
                          {(more || options.detail === "Detailed") &&
                            a &&
                            b && (
                              <p>
                                White evaluation {label(a)} → {label(b)} · D
                                {a.depth}/{b.depth} · {notes[i - 1]?.theme}
                              </p>
                            )}
                        </div>
                      ) : (
                        <p>Starting position</p>
                      )}
                      {showIdeas && (
                        <small>
                          {idea.map((l) => l.kind + " " + l.to).join(" · ")}
                        </small>
                      )}
                    </Recommendations>
                    {a && (
                      <details>
                        <summary>More · Engine depth</summary>
                        <div className="row">
                          <small>
                            {notes[i - 1]?.confidence} · D{a.depth}
                          </small>
                          <button
                            disabled={!!busy}
                            onClick={() => review(game, i - 1)}
                          >
                            Deepen before
                          </button>
                          {b && b.line.length > 0 && (
                            <button
                              disabled={!!busy}
                              onClick={() => review(game, i)}
                            >
                              Deepen after
                            </button>
                          )}
                        </div>
                      </details>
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
              {((!variation && !overview) || sheet) && (
                <div className={"moves" + (sheet ? " sheet" : "")}>
                  {sheet && (
                    <button
                      className="dismiss"
                      onClick={() => openSheet(false)}
                    >
                      Close moves
                    </button>
                  )}
                  {moves.map((x, j) => (
                    <button
                      key={j}
                      className={i === j + 1 ? "active" : ""}
                      onClick={() => {
                        navigate(j + 1);
                        openSheet(false);
                      }}
                    >
                      {x.before.split(" ")[5]}
                      {x.color === "w" ? ". " : "… "}
                      {x.san}{" "}
                      {!focus && (
                        <span
                          className={"moveGrade " + verdict(j)}
                          title={verdict(j)}
                          aria-label={verdict(j)}
                        >
                          {
                            (
                              {
                                Book: "≡",
                                Best: "★",
                                Excellent: "✓",
                                Good: "✓",
                                Inaccuracy: "?!",
                                Mistake: "?",
                                Miss: "×",
                                Blunder: "??",
                                Great: "!",
                                Brilliant: "!!",
                              } as Record<string, string>
                            )[verdict(j)]
                          }
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {practice && m && a && (
                <Practice
                  record={(win) => {
                    const old = game.attempts?.[i];
                    const wins = (old?.wins || 0) + (win ? 1 : 0);
                    patch({
                      attempts: {
                        ...game.attempts,
                        [i]: {
                          tries: (old?.tries || 0) + 1,
                          wins,
                          due:
                            Date.now() +
                            (win ? Math.min(30, 2 ** wins) * 86400000 : 600000),
                        },
                      },
                    });
                  }}
                  audio={audio}
                  move={m}
                  score={a}
                  close={() => train(false)}
                />
              )}
              <small>
                {offline
                  ? "Cached · reopen for offline analysis"
                  : "Online mode"}
                　·　White perspective
              </small>
            </aside>
          </main>
        </>
      )}
      <dialog ref={dialog}>
        <button
          style={{ float: "right" }}
          onClick={() => dialog.current?.close()}
        >
          Close
        </button>
        <h2>Import game</h2>
        <p>Finished standard games only. Never use Rook during play.</p>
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
        {updated && (
          <button
            disabled={!!busy || saveState !== "✓ Saved"}
            onClick={() => location.reload()}
          >
            Update available · reload
          </button>
        )}{" "}
        Rook 2.0 · Local library · Unaffiliated with Chess.com or Lichess ·{" "}
        <a href="./notices.txt">Licenses & source</a>
      </footer>
    </div>
  );
}
async function startup() {
  const index = await get(key + ":index");
  if (index) {
    const games = await getMany<Game>(index.ids);
    if (games.some((g) => !g)) throw Error("Missing saved game");
    return {
      ...index,
      games: (games as Game[]).map((g) => ({
        ...g,
        id: sourceId(g.pgn) ?? g.id,
        site: g.site || source(g.pgn),
        result: g.result || g.pgn.match(/\[Result "([^"]+)"/)?.[1],
      })),
    };
  }
  const old = await get(key);
  if (!old) return;
  const games = restore(
    old.games.map((g: Game) => ({
      ...g,
      checked: g.s.length === identify(g.pgn).moves.length + 1,
    })),
  );
  return { ...old, games: games.map((g) => ({ ...make(g.pgn), ...g })) };
}
async function start(spectator = false) {
  const saved = await startup().catch(() => ({ storageError: true }));
  createRoot(document.getElementById("root")!).render(
    <App saved={{ ...saved, spectator }} />,
  );
}
if (navigator.locks)
  void navigator.locks.request(
    key + ":writer",
    { ifAvailable: true },
    async (lock) => {
      await start(!lock);
      if (lock)
        await new Promise<void>((done) =>
          window.addEventListener("pagehide", () => done(), { once: true }),
        );
    },
  );
else void start();
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload();
});
function Lessons({
  notes,
  moves,
  player,
  white,
  black,
  go,
  elapsed,
}: {
  notes: ReturnType<typeof assess>[];
  moves: Move[];
  player?: string;
  white: string;
  black: string;
  go: (j: number) => void;
  elapsed: string[];
}) {
  const own =
    player === white.toLowerCase()
      ? "w"
      : player === black.toLowerCase()
        ? "b"
        : undefined;
  const decisions = notes
    .map((x, j) => ({ ...x, j, m: moves[j] }))
    .filter((x) => !own || x.m.color === own);
  const costly = decisions
    .filter((x) => x.drop >= 5)
    .sort((a, b) => b.drop - a.drop);
  const best =
    decisions.find((x) => x.grade === "Brilliant" || x.grade === "Great") ??
    decisions.find((x) => x.grade === "Best");
  const slow = [...decisions].sort(
    (a, b) =>
      parseFloat(elapsed[b.j]?.slice(3) || "0") -
      parseFloat(elapsed[a.j]?.slice(3) || "0"),
  )[0];
  return (
    <details className="lessons">
      <summary>
        {own ? "Your" : "Game"} lessons ·{" "}
        {costly[0] ? "Revisit " + costly[0].m.san : "Key decisions"}
      </summary>
      {costly.slice(0, 3).map((x) => (
        <p key={x.j}>
          <button onClick={() => go(x.j + 1)}>
            {x.m.san} · {x.grade}
          </button>{" "}
          {x.reason || x.text}
        </p>
      ))}
      {best && (
        <button onClick={() => go(best.j + 1)}>Highlight · {best.m.san}</button>
      )}
      {slow && elapsed[slow.j] && (
        <button onClick={() => go(slow.j + 1)}>
          Longest think · {slow.m.san}
          {elapsed[slow.j]}
        </button>
      )}
    </details>
  );
}
function Comparison({
  move,
  a,
  b,
  preview,
}: {
  move: import("chess.js").Move;
  a: import("./engine").Score;
  b: import("./engine").Score;
  preview: boolean;
}) {
  const top = a.line[0],
    score = playedScore(move, a, b);
  if (!top) return null;
  const same = top === move.san;
  const loss = (move.color === "w" ? 1 : -1) * (a.cp - score.cp);
  return (
    <div className="moveComparison">
      <strong>
        {preview ? "Preview" : "Stockfish"} ·{" "}
        {same ? "Top choice" : "Best " + top} {label(a)}
      </strong>
      {!same && (
        <span>
          Played {move.san} {label(score)}
        </span>
      )}
      <small>
        {a.cloud || b.cloud ? "Cloud preview" : "D" + a.depth}
        {!same && (score === b ? " · after D" + b.depth : " · same position")}
        {!same &&
          a.mate == null &&
          score.mate == null &&
          (loss < 0 ? " · searches disagree" : " · " + loss + " cp lost")}
      </small>
    </div>
  );
}
function Calculation({
  stage,
  moves,
  ply,
  hiddenMove,
}: {
  stage: string;
  moves: Move[];
  ply: number;
  hiddenMove: boolean;
}) {
  const checking = stage.startsWith("Checking");
  const single = stage === "Deepening" || stage === "Position";
  const m = moves[ply - 1];
  const [n, total] = checking
    ? stage.slice(9).split("/").map(Number)
    : [ply, moves.length];
  const text = stage.startsWith("Preview")
    ? "Quick preview"
    : stage === "Preparing"
      ? "Starting Stockfish…"
      : checking
        ? "Checking key moves"
        : single
          ? "Deepening analysis"
          : "Calculating moves";
  return (
    <section className="calculation" aria-label="Stockfish progress">
      <div>
        <b>{text}</b>
        <small>
          {!hiddenMove && m
            ? m.before.split(" ")[5] + (m.color === "w" ? ". " : "… ") + m.san
            : ""}
          {!single && "  ·  " + n + " / " + total}
        </small>
      </div>
      <progress
        aria-label={text}
        max={total}
        value={single || !n ? undefined : n - 1}
      />
    </section>
  );
}
