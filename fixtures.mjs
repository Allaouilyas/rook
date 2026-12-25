import { createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const server = await createServer({
  server: { host: "127.0.0.1", port: 0 },
  plugins: [
    {
      name: "unit",
      configureServer(s) {
        s.middlewares.use((req, res, next) => {
          if (req.url === "/fixture") {
            res.setHeader("Content-Type", "text/html");
            res.end("<title>Rook tests</title>");
          } else next();
        });
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({ channel: "msedge" });
try {
  const p = await browser.newPage();
  await p.goto(server.resolvedUrls.local[0] + "fixture");
  const result = await p.evaluate(async () => {
    const { Chess } = await import("/node_modules/chess.js/dist/esm/chess.js");
    const { material, identify, opening, restore, assess } =
      await import("/library.ts");
    const { ideaLines } = await import("/coach.tsx");
    const { finished, completed } = await import("/profiles.tsx");
    const { grade } = await import("/engine.ts");
    let count = 0;
    const check = (test, message) => {
      if (!test) throw Error(message);
      count++;
    };
    const { accuracyOf, loss, moveAccuracy } = await import("/engine.ts");
    const row = (accuracy, confidence = "") => ({ accuracy, confidence });
    check(accuracyOf([row(100), row(100)]) === 100, "perfect");
    check(accuracyOf([row(0), row(100, "Forced")]) === 0, "forced");
    check(accuracyOf([row(100, "Forced")]) === undefined, "no choice");
    check(accuracyOf([row(100), row(0)]) < 50, "severe penalty");
    check(moveAccuracy(10) < moveAccuracy(5), "monotone");
    const L = (color, cp, end) =>
      loss({ color, san: "a3" }, { cp, line: ["d4"] }, { cp: end });
    check(Math.abs(L("w", 0, -100) - L("b", 0, 100)) < 1e-9, "symmetry");
    check(
      L("w", 1000, 900) < L("w", 0, -100) && L("b", 0, -100) === 0,
      "saturation",
    );
    const chess = new Chess();
    for (const san of ["e4", "a6", "e5", "d5", "exd6"]) chess.move(san);
    check(material(chess.fen()) === 1, "en passant");
    const c = new Chess("7k/P7/8/8/8/8/8/7K w - - 0 1");
    c.move("a8=N");
    check(material(c.fen()) === 3, "underpromotion");
    const pos = new Chess();
    pos.loadPgn("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O");
    check(pos.get("g1").type === "k" && pos.get("f1").type === "r", "castling");
    check(opening(pos.history({ verbose: true })).count >= 5, "opening book");
    const knight = new Chess();
    knight.move("e4");
    knight.move("e5");
    const m = knight.move("Nf3");
    check(
      ideaLines(m).some((x) => x.kind === "Attacks" && x.to === "e5"),
      "knight idea",
    );
    const reply = knight.move("Nc6");
    check(
      ideaLines(reply).some((x) => x.kind === "Protects" && x.to === "e5"),
      "defense",
    );
    const score = (cp, line) => ({ cp, line, depth: 14 });
    check(
      grade(m, score(0, ["Bc4"]), score(-500, [])) === "Blunder",
      "white blunder",
    );
    check(
      grade(reply, score(0, ["Nf6"]), score(500, [])) === "Blunder",
      "black blunder",
    );
    check(grade(m, score(0, ["Nf3"]), score(0, [])) === "Best", "best");
    check(
      assess([m], [score(0, ["Nf3"]), score(0, [])], 0, 1).grade === "Book",
      "book",
    );
    const trap = assess(
      [m],
      [
        score(0, ["Nf3"]),
        { ...score(0, ["Nc6"]), confirmed: true, second: score(300, ["a6"]) },
      ],
      0,
      0,
    );
    check(trap.tricky && trap.grade === "Best", "secondary tricky label");
    const tags =
      '[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/1234"]\n[White "Ana"]\n[Black "Bob"]\n[Result "1/2-1/2"]\n\n';
    const draw = tags + "1. d4 d5 1/2-1/2";
    check(finished(draw, "bob") && !finished(draw, "other"), "draw");
    check(
      !finished(draw.replaceAll("1/2-1/2", "*")) &&
        !finished(draw.replace("d4", "d9")),
      "reject incomplete and malformed",
    );
    check(identify(draw).id === "chess:live:1234", "provider id");
    check(
      identify(draw).id !== identify(draw.replace("1234", "1235")).id,
      "separate rematch",
    );
    const { playedAt, sourceId } = await import("/library.ts");
    check(
      sourceId(draw.replace("1234", "195b00-aa")) !==
        sourceId(draw.replace("1234", "195c00-bb")),
      "UUID collision",
    );
    const timed = { pgn: '[UTCDate "2026.12.25"]\n[UTCTime "01:40:00"]' };
    check(
      playedAt(timed).sort === "2026.12.25 01:40:00" &&
        playedAt(timed).text.endsWith("local"),
      "game start time",
    );
    check(
      playedAt({ pgn: draw, date: "2026.12.25" }).text === "2026.12.25",
      "unknown start time",
    );
    const { missingStarts } = await import("/library.ts");
    const savedGame = {
      pgn: draw,
      id: "chess:live:1234",
      players: ["Ana", "Bob"],
      date: "2026.12.25",
    };
    const remote = {
      pgn: timed.pgn + "\n" + draw.replace("1234", "abc-123"),
      url: "https://www.chess.com/game/live/1234",
    };
    check(
      missingStarts([savedGame], [remote]).get(savedGame.id) ===
        "2026.12.25 01:40:00",
      "recover original time",
    );
    check(
      missingStarts([{ ...savedGame, id: "other" }], [remote, remote]).size ===
        0,
      "ambiguous rematches",
    );
    const g = restore([{ pgn: draw, s: [], at: 90, queued: "x" }])[0];
    check(g.at === 2 && !g.checked && !g.queued, "safe restore");
    let failed = false;
    try {
      restore([{ pgn: draw, s: [score(0, ["a9"])] }]);
    } catch {
      failed = true;
    }
    check(failed, "invalid variation rejected");
    const long = new Chess();
    for (let i = 0; i < 120; i++) {
      const moves = long.moves();
      if (!moves.length) break;
      long.move(moves[(i * 37 + 7) % moves.length]);
    }
    check(identify(long.pgn()).moves.length >= 80, "long game");
    const original = window.fetch;
    const urls = [];
    const t = new Date();
    t.setUTCDate(1);
    t.setUTCMonth(t.getUTCMonth() - 1);
    t.setUTCDate(15);
    const who = { site: "Chess.com", name: "bob", since: +t };
    const signal = new AbortController().signal;
    window.fetch = async (url, init) => {
      check(init.cache === "no-cache", "revalidate monthly archive");
      urls.push(url);
      return Response.json({ games: [] });
    };
    await completed(who, signal);
    check(urls.length === 2 && urls[0] !== urls[1], "month boundary");
    const stamp = new Date(Date.now() - 2000).toISOString();
    const exportGame =
      '[Event "Live Chess"]\n[Timezone "UTC"]\n[EndDate "' +
      stamp.slice(0, 10).replaceAll("-", ".") +
      '"]\n[EndTime "' +
      stamp.slice(11, 19) +
      '"]\n' +
      draw;
    window.fetch = async (url) =>
      url.endsWith("/pgn")
        ? new Response(exportGame)
        : Response.json({ games: [] });
    check(
      (
        await completed(
          { ...who, since: Date.now() - 60000 },
          signal,
          undefined,
          true,
        )
      ).length === 1,
      "delayed JSON fallback",
    );
    let requests = 0;
    window.fetch = async () => {
      requests++;
      return new Response("", {
        status: 429,
        headers: { "Retry-After": "90" },
      });
    };
    for (let j = 0; j < 2; j++) await completed(who, signal).catch(() => {});
    check(requests === 1, "429 backoff");
    window.fetch = original;
    return count;
  });
  assert(result >= 18);
  console.log(
    "PASS",
    result,
    "rules, coaching, grades, archive and persistence fixtures",
  );
} finally {
  await browser.close();
  await server.close();
}
