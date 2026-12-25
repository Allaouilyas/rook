import { useEffect, useRef, useState } from "react";
import { completed, keyOf, type Link } from "./profiles";
import { get, set as storeCursor } from "idb-keyval";
import { createEngine } from "./search";
export const automatic = createEngine(false);

export function useMonitor(
  links: Link[],
  paused: boolean,
  receive: (games: string[], p: Link) => void,
  sync: (rows: { url?: string; pgn: string }[], p: Link) => void,
) {
  const [status, set] = useState("Monitoring off");
  const manual = useRef<(() => void) | null>(null);
  const [next, due] = useState(0),
    [now, clock] = useState(Date.now);
  useEffect(() => {
    if (!next) return;
    const timer = setInterval(() => clock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [next]);
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const receiver = useRef(receive);
  receiver.current = receive;
  useEffect(() => {
    due(0);
    const active = links.filter((p) => p.auto);
    if (paused || !active.length) {
      set(paused ? "Monitoring paused" : "Monitoring off");
      return;
    }
    const ctrl = new AbortController();
    const { signal } = ctrl;
    let timer = 0,
      running = false,
      last = 0;
    const retries = new Map<
      string,
      { count: number; until: number; error: string }
    >();
    let unlock = () => {};
    async function tick(extra = false) {
      if (signal.aborted || running) return;
      clearTimeout(timer);
      due(0);
      if (!navigator.onLine) {
        set("Offline · waiting for connection");
        return;
      }
      running = true;
      last = Date.now();
      const failures: string[] = [];
      let latest = 0;
      for (const p of active) {
        if (signal.aborted) return;
        try {
          const backoff = retries.get(keyOf(p));
          if (backoff && Date.now() < backoff.until) {
            failures.push(backoff.error);
            continue;
          }
          set("Checking " + p.site + " · " + p.name + "…");
          const marker = location.pathname + ":last-check:" + keyOf(p);
          const previous = await get<number>(marker).catch(() => undefined);
          const rows = await completed(
            { ...p, since: Math.max(p.since, (previous || 0) - 86400000 * 2) },
            signal,
            (t) => {
              latest = Math.max(t, latest);
            },
            extra,
            (games) => syncRef.current(games, p),
          );
          if (signal.aborted) return;
          retries.delete(keyOf(p));
          receiver.current(rows, p);
          await storeCursor(marker, last).catch(() => {});
        } catch (e) {
          if (!signal.aborted) {
            const id = keyOf(p),
              count = (retries.get(id)?.count || 0) + 1;
            const error =
              id + " · " + (e instanceof Error ? e.message : "Unavailable");
            retries.set(id, {
              count,
              until: Date.now() + Math.min(600000, 30000 * 2 ** count),
              error,
            });
            failures.push(error);
          }
        }
      }
      if (signal.aborted) return;
      running = false;

      set(
        failures.length
          ? failures.join(" / ") + " · retrying, or import PGN"
          : "Waiting for finished games · checked " +
              new Date().toLocaleTimeString() +
              (latest
                ? " · Latest finish reported " +
                  new Date(latest).toLocaleString()
                : " · No recent finishes reported"),
      );
      const interval = active.some((p) => p.site === "Chess.com")
        ? document.hidden
          ? 20000
          : 15000
        : 60000;
      const delay = Math.max(
        interval,
        Math.min(
          ...active.map(
            (p) => (retries.get(keyOf(p))?.until || 0) - Date.now(),
          ),
        ),
      );
      clock(Date.now());
      due(Date.now() + delay);
      timer = window.setTimeout(tick, delay);
    }
    function wake() {
      if (!document.hidden && Date.now() - last > 3000) void tick(true);
    }
    function online() {
      void tick();
    }
    async function lead() {
      if (signal.aborted) return;
      automatic.prepare();
      manual.current = () => void tick(true);
      document.addEventListener("visibilitychange", wake);
      window.addEventListener("focus", wake);
      window.addEventListener("online", online);
      void tick();
      await new Promise<void>((resolve) => {
        unlock = resolve;
      });
    }
    if (navigator.locks) {
      set("Waiting for monitor · one tab at a time");
      navigator.locks
        .request(location.pathname + "rook-monitor", { signal }, lead)
        .catch(() => {
          if (!signal.aborted) set("Monitoring unavailable");
        });
    } else set("Use a browser with Web Locks for automatic review.");
    return () => {
      manual.current = null;
      ctrl.abort();
      unlock();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", online);
    };
  }, [links, paused]);
  return {
    status,
    seconds: next ? Math.max(0, Math.ceil((next - now) / 1000)) : null,
    check: () => manual.current?.(),
  };
}
