import { playedAt } from "./library";
import { lichess, finished } from "./profiles";
import { useRef, useState } from "react";
import { get, set } from "idb-keyval";
import { poolFor } from "./report";
function readGame(pgn: string) {
  const tags = Object.fromEntries(
    [...pgn.matchAll(/^\s*\[(\w+)\s+"(.*)"\s*\]/gm)].map((m) => [m[1], m[2]]),
  );
  return {
    pgn,
    white: tags.White || "White",
    black: tags.Black || "Black",
    result: tags.Result || "*",
    date: tags.UTCDate || tags.Date || "",
    time: tags.UTCTime || "",
    pool: poolFor(tags.TimeControl || ""),
    variant: tags.Variant || "Standard",
  };
}
type Item = ReturnType<typeof readGame>;
export function Archive({
  name,
  site = "Chess.com",
  open,
}: {
  name: string;
  site?: string;
  open: (pgn: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [list, fill] = useState<Item[]>([]),
    [months, options] = useState<string[]>([]),
    [month, pick] = useState(new Date().toISOString().slice(0, 7)),
    [msg, note] = useState(""),
    [busy, wait] = useState(false),
    [search, query] = useState(""),
    [pool, filter] = useState(""),
    [result, setResult] = useState(""),
    [max, limit] = useState(40);
  const api =
    "https://api.chess.com/pub/player/" + encodeURIComponent(name) + "/games/";
  const prefix =
    "rook-archive:" +
    location.pathname +
    ":" +
    (site === "Lichess" ? "li:" : "") +
    name +
    ":";
  function reset(items: Item[], title: string) {
    const standard = items.filter(
      (g) => /^(standard|chess|normal)$/i.test(g.variant) && finished(g.pgn),
    );
    fill(standard);
    query("");
    filter("");
    setResult("");
    limit(40);
    note(title + " · " + standard.length + " completed games");
  }
  async function fetchJson(path: string) {
    const r = await fetch(api + path, { signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw Error(String(r.status));
    return r.json();
  }
  async function browse(index: boolean) {
    if (!name || busy) return;
    wait(true);
    note("Checking " + site + "…");
    let chosen = month;
    try {
      if (site === "Lichess") {
        const start = Date.parse(chosen + "-01T00:00:00Z"),
          end = new Date(start);
        end.setUTCMonth(end.getUTCMonth() + 1);
        const rows = (
          await lichess(
            name,
            index ? 0 : start,
            index ? Date.now() : end.getTime() - 1,
            undefined,
            index,
          )
        ).map(readGame);
        reset(rows, index ? "Latest" : chosen);
        if (!index) await set(prefix + chosen, rows);
        return;
      }
      if (index) {
        let dates: string[] = [];
        try {
          const data = await fetchJson("archives");
          dates = data.archives
            .map((url: string) => url.slice(-7).replace("/", "-"))
            .filter((x: string) => /^\d{4}-\d{2}$/.test(x))
            .sort()
            .reverse();
          await set(prefix + "dates", dates).catch(() => {});
        } catch {
          dates = (await get(prefix + "dates")) || [];
        }
        if (!dates.length) throw Error();
        options(dates);
        chosen = dates[0];
        pick(chosen);
      }
      if (!/^\d{4}-\d{2}$/.test(chosen)) throw Error();
      const json = await fetchJson(chosen.replace("-", "/"));
      const rows: Item[] = json.games
        .filter(
          (g: { rules: string; pgn: string }) => g.rules === "chess" && g.pgn,
        )
        .reverse()
        .map((g: { pgn: string; time_class: string }) => ({
          ...readGame(g.pgn),
          pool: g.time_class,
        }));
      reset(rows, chosen);
      await set(prefix + chosen, rows).catch(() =>
        note("Loaded this month but could not save an offline copy."),
      );
    } catch {
      const cached = await get<Item[]>(prefix + chosen).catch(() => undefined);
      if (cached) reset(cached, chosen + " · saved copy");
      else {
        fill([]);
        note(
          "Could not load this month. Try another date or open a PGN export below.",
        );
      }
    } finally {
      wait(false);
    }
  }
  function outcome(g: Item) {
    if (!name || ![g.white.toLowerCase(), g.black.toLowerCase()].includes(name))
      return g.result;
    return g.result === "1/2-1/2"
      ? "Draw"
      : (g.result === "1-0") === (g.white.toLowerCase() === name)
        ? "Win"
        : "Loss";
  }
  const matches = list.filter(
    (g) =>
      (!result || result === outcome(g)) &&
      (!pool || pool === g.pool) &&
      (g.white + " " + g.black + " " + g.date)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <button
        onClick={() => {
          ref.current?.showModal();
          if (name && !list.length) browse(true);
        }}
      >
        Game archive
      </button>
      <dialog ref={ref} className="archive">
        <button style={{ float: "right" }} onClick={() => ref.current?.close()}>
          Close
        </button>
        <h2>Game archive</h2>
        {name ? (
          <>
            <p>
              @{name} · {site}
            </p>
            <div className="row">
              {months.length > 0 && (
                <select
                  aria-label="Available months"
                  value={month}
                  onChange={(e) => pick(e.target.value)}
                  disabled={busy}
                >
                  {months.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              )}
              <input
                type="month"
                aria-label="Month"
                value={month}
                disabled={busy}
                onChange={(e) => pick(e.target.value)}
              />
              <button disabled={busy || !month} onClick={() => browse(false)}>
                Load month
              </button>
              <button disabled={busy} onClick={() => browse(true)}>
                Latest
              </button>
            </div>
            <p>
              <a
                href={"https://www.chess.com/games/archive/" + name}
                target="_blank"
                rel="noreferrer"
              >
                Chess.com archive ↗
              </a>
              　
              <a
                href={api + month.replace("-", "/") + "/pgn"}
                target="_blank"
                rel="noreferrer"
              >
                Download monthly PGN ↗
              </a>
            </p>
          </>
        ) : (
          <p>
            Link a Chess.com username to browse previous months, or open a PGN
            collection here.
          </p>
        )}
        <label>
          Open one or more games from a PGN{" "}
          <input
            disabled={busy}
            type="file"
            accept=".pgn,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const raw = await f.text();
                reset(
                  raw
                    .trim()
                    .split(/\r?\n(?=\s*\[Event\s+")/)
                    .filter((x) => x.trim())
                    .map(readGame),
                  f.name,
                );
              } catch {
                note("Unable to read that PGN.");
              }
            }}
          />
        </label>
        <p role="status">{msg}</p>
        {list.length > 0 && (
          <>
            <div className="row">
              <input
                placeholder="Opponent or date"
                value={search}
                onChange={(e) => query(e.target.value)}
              />
              <select
                aria-label="Time control"
                value={pool}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All speeds</option>
                {["bullet", "blitz", "rapid", "daily"].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <select
                aria-label="Result"
                value={result}
                onChange={(e) => setResult(e.target.value)}
              >
                <option value="">All results</option>
                {[...new Set(list.map(outcome))].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <p>{matches.length} matches · Select a game to review</p>
            <div className="games">
              {matches.slice(0, max).map((g, j) => (
                <button
                  key={j}
                  disabled={busy}
                  onClick={() => {
                    ref.current?.close();
                    open(g.pgn);
                  }}
                >
                  <span>{outcome(g)}</span>
                  {g.white} vs {g.black}
                  <br />
                  <small>
                    {playedAt(g).text} · {g.pool}
                  </small>
                </button>
              ))}
              {matches.length > max && (
                <button onClick={() => limit(max + 40)}>Show more</button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
