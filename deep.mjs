import { createServer } from "vite";
import { chromium } from "playwright";
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, open: false },
  plugins: [
    {
      name: "bench",
      configureServer(s) {
        s.middlewares.use((req, res, next) => {
          if (req.url.startsWith("/stockfish-18")) req.url = "/dist" + req.url;
          if (req.url === "/bench") {
            res.setHeader("Content-Type", "text/html");
            return res.end("<title>Rook benchmark</title>");
          }
          next();
        });
      },
    },
  ],
});
await server.listen();
const browser = await chromium.launch({ channel: "msedge" });
try {
  const p = await browser.newPage();
  await p.goto(server.resolvedUrls.local[0] + "bench");
  console.log(
    await p.evaluate(async () => {
      const { Chess } =
        await import("/node_modules/chess.js/dist/esm/chess.js");
      const { createEngine } = await import("/search.ts");
      const { grade, playedScore } = await import("/engine.ts");
      const c = new Chess();
      for (const s of ["d4", "d5", "Nc3", "Nc6"]) c.move(s);
      const moves = [c.move("Nxd5"), c.move("Qxd5")];
      const results = [];
      for (const mode of ["fresh", "reopened"]) {
        const { search } = createEngine();
        const start = performance.now();
        const args = [moves, 18, new AbortController().signal, () => {}];
        const preview = await search(
          moves,
          8,
          args[2],
          args[3],
          [],
          undefined,
          false,
          false,
        );
        preview[0] = {
          cloud: "test",
          requested: 8,
          depth: 75,
          line: ["Nxd5"],
          cp: 500,
        };
        const scores = await search(...args, preview);
        const [a, b] = scores;
        const actual = playedScore(moves[0], a, b);
        const result = {
          mode,
          ms: Math.round(performance.now() - start),
          depths: scores.map((x) => x.depth),
          best: a.line[0],
          cp: a.cp,
          played: actual.cp,
          grade: grade(moves[0], a, b),
        };
        if (
          scores.some((x) => x.cloud || x.depth < 18) ||
          actual === b ||
          a.cp - actual.cp < 100 ||
          b.line[0] !== "Qxd5"
        )
          throw Error(JSON.stringify(result));
        results.push(result);
      }
      return results;
    }),
  );
} finally {
  await browser.close();
  await server.close();
}
