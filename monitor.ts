import { useEffect, useRef, useState } from "react";
import { completed, keyOf, type Link } from "./profiles";
import { get, set as storeCursor } from "idb-keyval";
import { prepare } from "./search";

export function useMonitor(
  links: Link[],
  paused: boolean,
  receive: (games: string[], p: Link) => void,
) {
  const [status, set] = useState("Monitoring off");
  const receiver = useRef(receive);
  receiver.current = receive;
  useEffect(() => {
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
    async function tick() {
      if (signal.aborted || running) return;
      clearTimeout(timer);
      if (!navigator.onLine) {
        set("Offline · waiting for connection");
        return;
      }
      running = true;
      last = Date.now();
      const failures: string[] = [];
      for (const p of active) {
        if (signal.aborted) return;
        try {
          const backoff = retries.get(keyOf(p));
          if (backoff && Date.now() < backoff.until) {
            failures.push(backoff.error);
            continue;
          }
          const marker = location.pathname + ":last-check:" + keyOf(p);
          const previous = await get<number>(marker).catch(() => undefined);
          const rows = await completed(
            { ...p, since: Math.max(p.since, (previous || 0) - 86400000 * 2) },
            signal,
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
              new Date().toLocaleTimeString(),
      );
      timer = window.setTimeout(
        tick,
        active.some((p) => p.site === "Chess.com")
          ? document.hidden
            ? 30000
            : 20000
          : 60000,
      );
    }
    function wake() {
      if (!document.hidden && Date.now() - last > 3000) void tick();
    }
    function online() {
      void tick();
    }
    async function lead() {
      if (signal.aborted) return;
      prepare();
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
      ctrl.abort();
      unlock();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", online);
    };
  }, [links, paused]);
  return status;
}
