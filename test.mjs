import { chromium } from "playwright";
import http from "node:http";
import fs from "node:fs";
const server = http
  .createServer((req, r) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (!path.startsWith("/rook/") || path.includes(".."))
      return r.writeHead(404).end();
    const file = "dist/" + (path.slice(6) || "index.html");
    if (!fs.existsSync(file)) return r.writeHead(404).end();
    r.setHeader(
      "Content-Type",
      {
        js: "application/javascript",
        wasm: "application/wasm",
        html: "text/html",
        css: "text/css",
      }[file.split(".").pop()] || "text/plain",
    );
    fs.createReadStream(file).pipe(r);
  })
  .listen(0, "127.0.0.1");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log(e.message));
  page.on("worker", (w) => console.log(w.url()));
  await page.goto(
    process.argv[2] || "http://127.0.0.1:" + server.address().port + "/rook/",
  );
  await page.waitForSelector("cg-board");
  console.log(
    await page.evaluate(async () => {
      const out = [];
      for (const url of [
        "https://api.chess.com/pub/player/hikaru/games/archives",
        "https://lichess.org/api/games/user/DrNykterstein?max=1",
      ])
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
          out.push(r.status);
        } catch (e) {
          out.push(String(e));
        }
      return out;
    }),
  );
  await page.getByText(/Cached/).waitFor({ timeout: 60000 });
  for (const offline of [false, true]) {
    if (offline) {
      await page.context().setOffline(true);
      await page.reload();
    }
    await page.locator("aside select").selectOption("9");
    await page.locator("aside .primary").click();
    await page
      .getByText(/Analyze again|Engine unavailable|No evaluation/)
      .waitFor({ timeout: 90000 });
    console.log(
      await page.evaluate(() => [
        crossOriginIsolated,
        document.querySelector("aside").innerText.slice(0, 160),
      ]),
    );
    await page.keyboard.press("Home");
    if (await page.locator("[role=alert]").count()) throw Error("engine");
  }
  await page.locator("header button").click();
  await page.locator("textarea").fill("1. f3 e5 2. g4 Qh4# 0-1");
  await page.getByText("Import & analyze").click();
  await page.getByText("Analyze again").waitFor({ timeout: 90000 });
  await page.getByText("Last", { exact: true }).click();
  await page.getByText(/Checkmate/).waitFor();
  console.log("Offline PGN passed");
} finally {
  await browser.close();
  server.close();
}

