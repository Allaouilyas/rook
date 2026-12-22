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
const browser = await chromium.launch(
  process.env.EDGE ? { channel: "msedge" } : {},
);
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
      await page.goto(page.url() + "?cached");
      await page.getByText("Accuracy", { exact: true }).waitFor();
      await page.context().setOffline(true);
    }
    await page.locator("aside select").selectOption("9");
    await page.locator("aside .row .primary").click();
    await page
      .getByText(/Analyze again|Engine unavailable|No evaluation/)
      .waitFor({ timeout: 90000 });
    console.log(
      await page.evaluate(() => [
        crossOriginIsolated,
        document.querySelector("aside").innerText.slice(0, 160),
      ]),
    );
    await page.getByText("Accuracy", { exact: true }).waitFor();
    const counts = await page.locator(".report td button").allTextContents();
    if (
      counts.length !== 20 ||
      counts.reduce((n, x) => n + Number(x), 0) !== 33
    )
      throw Error("Incorrect totals");
    await page.locator(".report td button:enabled").first().click();
    await page.getByText(/Retry move/).click();
    await page.getByText("Show line", { exact: true }).click();
    await page.locator(".practice").getByText("Close").click();
    if (await page.locator("[role=alert]").count()) throw Error("engine");
  }
  await page.getByText("Link Chess.com").click();
  await page.getByLabel("Chess.com username").fill("Example");
  await page.getByText("Link profile").click();
  await page.getByText(/Username saved locally/).waitFor();
  await page.getByText(/Import ratings if/).click()
  await page.getByLabel("Public stats JSON").fill('{"chess_blitz":{"last":{"rating":1600}}}')
  await page.getByText("blitz 1600",{exact:true}).waitFor()
  await page.locator(".profile").getByText("Close").click();
  await page.locator("header > .primary").click();
  await page
    .locator("dialog[open] textarea")
    .fill(
      '[White "Example"]\n[Black "Opponent"]\n[TimeControl "300"]\n[WhiteElo "1587"]\n[BlackElo "1700"]\n\n1. f3 e5 2. g4 Qh4# 0-1',
    );
  await page.getByText("Import & analyze").click();
  await page.getByText("Analyze again").waitFor({ timeout: 90000 });
  await page.getByText("1587", { exact: true }).waitFor();
  await page.getByText("1600", {exact:true}).waitFor();
  await page.getByText(/Example \(you\)/).waitFor();
  await page.getByText("Moves", { exact: true }).click();
  await page.getByText("Last", { exact: true }).click();
  await page.getByText(/Checkmate/).waitFor();
  console.log("Offline PGN passed");
} finally {
  await browser.close();
  server.close();
}
