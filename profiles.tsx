import { useEffect, useRef, useState } from "react";
import type { Game } from "./library";
import { Chess } from "chess.js";
export type Provider = "Chess.com" | "Lichess";
export type Link = {
  site: Provider;
  name: string;
  auto: boolean;
  since: number;
};
export const keyOf = (x: Link) => x.site + ":" + x.name.toLowerCase();
export const matches = (g: Game, p: Link) =>
  (!g.site || g.site === p.site) &&
  g.players?.some((n) => n.toLowerCase() === p.name.toLowerCase());
export function source(pgn: string): Provider | undefined {
  const site = pgn.match(/^\[Site "([^"]+)"/im)?.[1] || "";
  if (/^https:\/\/lichess\.org\//i.test(site)) return "Lichess";
  if (/^(https:\/\/(www\.)?)?chess\.com(\/|$)/i.test(site)) return "Chess.com";
}
export function finished(pgn: string, name?: string) {
  const tag = (key: string) =>
    pgn.match(new RegExp("^\\[" + key + ' "([^"]+)"\\]', "mi"))?.[1];
  const result = tag("Result");
  if (
    !result ||
    !["1-0", "0-1", "1/2-1/2"].includes(result) ||
    !pgn.trim().endsWith(result) ||
    !/^(standard|chess|normal)$/i.test(tag("Variant") || "Standard") ||
    /abort|unterminated|in progress/i.test(tag("Termination") || "")
  )
    return false;
  if (
    name &&
    ![tag("White"), tag("Black")].some(
      (n) => n?.toLowerCase() === name.toLowerCase(),
    )
  )
    return false;
  try {
    const c = new Chess();
    c.loadPgn(pgn);
    return !!c.history().length && c.getHeaders().Result === result;
  } catch {
    return false;
  }
}
const hold = new Map<string, number>();
async function read(url: string, signal?: AbortSignal, json = false) {
  const host = new URL(url).host;
  if (Date.now() < (hold.get(host) || 0))
    throw Error("Provider is cooling down");
  const r = await fetch(url, {
    cache: "no-cache",
    headers: { Accept: json ? "application/x-ndjson" : "*/*" },
    signal: AbortSignal.any([
      AbortSignal.timeout(30000),
      ...(signal ? [signal] : []),
    ]),
  });
  if (r.status === 429) {
    const delay = Number(r.headers.get("retry-after"));
    hold.set(host, Date.now() + 1000 * Math.max(60, delay || 120));
    throw Error("Rate limited");
  }
  if (!r.ok) throw Error("Provider returned " + r.status);
  return r;
}
export async function lichess(
  name: string,
  since: number,
  until: number,
  signal?: AbortSignal,
  latest = false,
) {
  const params = new URLSearchParams({
    finished: "true",
    ongoing: "false",
    clocks: "true",
    evals: "false",
    opening: "true",
    perfType: "bullet,blitz,rapid,classical,correspondence,ultraBullet",
    since: String(since),
    until: String(until),
  });
  if (latest) params.set("max", "1");
  const raw = await (
    await read(
      "https://lichess.org/api/games/user/" +
        encodeURIComponent(name) +
        "?" +
        params,
      signal,
    )
  ).text();
  return raw
    .trim()
    .split(/\r?\n(?=\[Event ")/)
    .map((x) => x.trim())
    .filter((p) => finished(p, name));
}
const lastExport = new Map<string, number>();
export async function completed(
  p: Link,
  signal: AbortSignal,
  latest?: (time: number) => void,
  extra = false,
  archive?: (games: { url?: string; pgn: string }[]) => void,
) {
  const now = Date.now(),
    since = p.since;
  if (p.site === "Lichess") {
    // Lichess filters by start time. Include games started before monitoring began.
    const qs = new URLSearchParams({
      since: String(Math.max(0, since - 86400000)),
      until: String(now),
      finished: "true",
      ongoing: "false",
      clocks: "true",
      pgnInJson: "true",
      evals: "false",
    });
    const response = await read(
      "https://lichess.org/api/games/user/" +
        encodeURIComponent(p.name) +
        "?" +
        qs,
      signal,
      true,
    );
    const entries = (await response.text())
      .split(/\r?\n/)
      .filter((x) => x.trim())
      .map((x) => JSON.parse(x));
    for (const g of entries)
      if (Number.isFinite(g.lastMoveAt) && g.status !== "started")
        latest?.(g.lastMoveAt);
    return entries
      .filter(
        (g) =>
          g.variant === "standard" &&
          [
            "mate",
            "resign",
            "stalemate",
            "timeout",
            "draw",
            "outoftime",
            "variantEnd",
          ].includes(g.status) &&
          Number.isFinite(g.lastMoveAt) &&
          g.lastMoveAt >= since &&
          g.lastMoveAt <= now &&
          g.pgn &&
          finished(g.pgn, p.name),
      )
      .sort((a, b) => a.lastMoveAt - b.lastMoveAt)
      .map((g) => g.pgn as string);
  }
  const cursor = new Date(since - 60000);
  cursor.setUTCDate(1);
  const rows: { end_time: number; pgn: string }[] = [];
  while (
    cursor.toISOString().slice(0, 7) <= new Date(now).toISOString().slice(0, 7)
  ) {
    const month = cursor.toISOString().slice(0, 7).replace("-", "/");
    const r = await read(
      "https://api.chess.com/pub/player/" +
        encodeURIComponent(p.name) +
        "/games/" +
        month,
      signal,
    );
    const body = await r.json();
    if (!signal.aborted)
      archive?.(
        body.games.filter(
          (g: { rules: string; end_time: number }) =>
            g.rules === "chess" &&
            Number.isFinite(g.end_time) &&
            g.end_time * 1000 <= now,
        ),
      );
    for (const g of body.games)
      if (g.rules === "chess" && Number.isFinite(g.end_time))
        latest?.(g.end_time * 1000);
    for (const g of body.games)
      if (
        g.rules === "chess" &&
        Number.isFinite(g.end_time) &&
        g.end_time * 1000 >= since &&
        g.end_time * 1000 <= now &&
        finished(g.pgn, p.name)
      )
        rows.push(g);

    // A separate public export can update before the JSON archive. Only
    // check on return or manual refresh, never bypass a provider cooldown.
    if (
      extra &&
      !rows.some((g) => now - g.end_time * 1000 < 60000) &&
      !signal.aborted &&
      month === new Date(now).toISOString().slice(0, 7).replace("-", "/") &&
      now - (lastExport.get(keyOf(p)) || 0) > 60000
    ) {
      lastExport.set(keyOf(p), now);
      try {
        const response = await read(
          "https://api.chess.com/pub/player/" +
            encodeURIComponent(p.name) +
            "/games/" +
            month +
            "/pgn",
          signal,
        );
        const text = await response.text();
        for (const pgn of text.split(/\r?\n(?=\[Event ")/)) {
          const day = pgn.match(/^\[EndDate "(\d{4}\.\d{2}\.\d{2})"\]/m)?.[1];
          const time = pgn.match(/^\[EndTime "(\d{2}:\d{2}:\d{2})"\]/m)?.[1];
          if (!day || !time || !/^\[Timezone "UTC"\]/m.test(pgn)) continue;
          const end = Date.parse(day.replaceAll(".", "-") + "T" + time + "Z");
          if (
            end >= since &&
            end <= now &&
            !rows.some((g) => g.end_time * 1000 === end) &&
            finished(pgn, p.name)
          ) {
            latest?.(end);
            rows.push({ pgn, end_time: end / 1000 });
          }
        }
      } catch {
        if (signal.aborted) throw Error("Cancelled");
      }
    }
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return rows.sort((a, b) => a.end_time - b.end_time).map((g) => g.pgn);
}
export function Profiles({
  links,
  active,
  update,
  choose,
  pause,
  paused,
  status,
  check,
  checking,
  latest,
  close,
}: {
  links: Link[];
  active: string;
  update: (v: Link[]) => void;
  choose: (id: string) => void;
  pause: () => void;
  paused: boolean;
  status: string;
  check?: () => void;
  checking: boolean;
  latest: (x: Link) => Promise<void>;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, type] = useState(""),
    [site, provider] = useState<Provider>("Chess.com"),
    [error, warn] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="accounts" onCancel={close}>
      <button style={{ float: "right" }} onClick={close}>
        Done
      </button>
      <h2>Playing profiles</h2>
      <p>
        Public usernames · saved in this browser. No passwords or ownership
        verification.
      </p>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const p = {
            name: name.trim().toLowerCase(),
            site,
            auto: false,
            since: Date.now(),
          };
          if (!/^[a-z0-9_-]{2,40}$/i.test(p.name))
            return warn("Enter a valid username.");
          if (!links.some((x) => keyOf(x) === keyOf(p))) update([...links, p]);
          choose(keyOf(p));
          type("");
          warn("");
        }}
      >
        <select
          aria-label="Provider"
          value={site}
          onChange={(e) => provider(e.target.value as Provider)}
        >
          <option>Chess.com</option>
          <option>Lichess</option>
        </select>
        <input
          aria-label="Public username"
          value={name}
          onChange={(e) => type(e.target.value)}
          placeholder="Username"
        />
        <button className="primary">Add profile</button>
      </form>
      <p role="status">{error || status}</p>
      {check && (
        <button disabled={checking} onClick={check}>
          {checking ? "Checking…" : "Check now"}
        </button>
      )}
      <div className="row">
        <button aria-pressed={!active} onClick={() => choose("")}>
          All accounts
        </button>
        <button onClick={pause}>
          {paused ? "Resume monitoring" : "Pause monitoring"}
        </button>
      </div>
      {links.map((p) => (
        <article key={keyOf(p)}>
          <div className="row">
            <button
              aria-pressed={active === keyOf(p)}
              onClick={() => choose(keyOf(p))}
            >
              {p.site} · {p.name}
            </button>
            <button
              onClick={async () => {
                warn("");
                try {
                  await latest(p);
                  close();
                } catch {
                  warn("No finished game available. Try PGN import.");
                }
              }}
            >
              Review latest game
            </button>
            <button
              onClick={() => {
                update(links.filter((x) => x !== p));
                if (active === keyOf(p)) choose("");
              }}
            >
              Unlink
            </button>
          </div>
          <label>
            <input
              type="checkbox"
              checked={p.auto}
              onChange={() =>
                update(
                  links.map((x) =>
                    x === p
                      ? {
                          ...x,
                          auto: !p.auto,
                          since: Math.floor(Date.now() / 1000) * 1000,
                        }
                      : x,
                  ),
                )
              }
            />{" "}
            Auto-review new finished games
          </label>
        </article>
      ))}
      <p>
        Leave this tab open. Publication delays and sleeping tabs may delay
        imports. Unlinking keeps saved games. Browse older games in Library.
      </p>
    </dialog>
  );
}
