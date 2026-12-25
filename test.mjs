import { checks } from "./checks.mjs";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { chromium, firefox } from "playwright";
import fs from "node:fs";
import http from "node:http";
const server = http
  .createServer((req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (!path.startsWith("/rook/") || path.includes(".."))
      return res.writeHead(404).end();
    const file = "dist/" + (path.slice(6) || "index.html");
    if (!fs.existsSync(file) || !fs.statSync(file).isFile())
      return res.writeHead(404).end();
    res.setHeader(
      "Content-Type",
      {
        js: "application/javascript",
        wasm: "application/wasm",
        html: "text/html",
        css: "text/css",
        webmanifest: "application/manifest+json",
        png: "image/png",
      }[file.split(".").pop()] || "text/plain",
    );
    fs.createReadStream(file).pipe(res);
  })
  .listen(0, "127.0.0.1");
const browser = await (process.env.FIREFOX ? firefox : chromium).launch(
  process.env.CHROME
    ? { executablePath: chromium.executablePath() }
    : process.env.EDGE
      ? { channel: "msedge" }
      : {},
);
const url =
  process.argv[2] || "http://127.0.0.1:" + server.address().port + "/rook/";
const profile = process.env.EDGE
  ? await chromium.launchPersistentContext("", {
      channel: "msedge",
      hasTouch: true,
    })
  : null;
const p = profile
  ? (profile.pages()[0] ?? (await profile.newPage()))
  : await browser.newPage({ hasTouch: true });
const errors = [];
p.on("pageerror", (e) => {
  errors.push(e.message);
  console.log("ERROR", e.message);
});
p.setDefaultTimeout(12000);
const btn = (name) => p.getByRole("button", { name, exact: true }),
  click = (name) => btn(name).click(),
  sel = (x) => p.locator(x);
const snap = async (name) => {
  if (process.env.PREVIEW)
    await p.screenshot({ path: "../tmp/" + name + ".png" });
};
const ready = async () => sel(".surface cg-board").waitFor();
const game =
  '[Event "Session"]\n[White "Ada"]\n[Black "Sam"]\n[WhiteElo "1567"]\n[Date "2025.01.01"]\n[TimeControl "300"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
async function load(pgn) {
  await sel("header .primary").click();
  await sel("dialog[open] textarea").fill(pgn);
  await click("Import & analyze");
}
async function waitDone() {
  await btn("Reanalyze").waitFor({ timeout: 280000 });
}
try {
  if (process.env.CHECKS) {
    await checks(browser, url);
  }
  await p.goto(url);
  await ready();
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await p.setViewportSize({ width, height });
    await p.evaluate(() => window.scrollTo(0, 0));
    const top = (await sel(".surface").boundingBox()).y;
    await btn("Previous move").tap();
    await p.keyboard.press("ArrowRight");
    await snap("screen" + width);
    const layout = await p.evaluate(() => [
      document.documentElement.scrollWidth,
      scrollY,
      document.querySelector(".surface").getBoundingClientRect().top,
    ]);
    console.log(
      width,
      layout,
      await p.evaluate(() =>
        Array.from(document.querySelectorAll("body *"))
          .filter((x) => x.getBoundingClientRect().right > innerWidth + 1)
          .slice(0, 5)
          .map((x) => x.tagName + "." + x.className),
      ),
    );
    assert.equal(layout[1], 0);
    assert(Math.abs(top - layout[2]) < 1);
    assert(layout[0] <= width + 1);
  }
  await p.setViewportSize({ width: 1366, height: 850 });
  await click("Show idea");
  await sel("svg.ideas path").first().waitFor({ state: "attached" });
  await click("Hide idea");
  await click("Preferences");
  await p.getByLabel("Explanation").selectOption("Detailed");
  await click("Done");
  await click("Focus");
  assert.equal(await sel(".stamp,.insight").count(), 0);
  await click("Focus");
  await click("First");
  const sq = async (f, r) => {
    const b = await sel(".surface").boundingBox();
    await p.touchscreen.tap(
      b.x + (b.width * (f - 0.5)) / 8,
      b.y + (b.height * (8.5 - r)) / 8,
    );
  };
  await sq(5, 2);
  await sq(5, 4);
  await btn("Return to game").waitFor();
  await sq(4, 7);
  await sq(4, 5);
  await sel(".sequence").getByText("d5").waitFor();
  await sq(5, 4);
  await sq(4, 5);
  await sel(".captures b")
    .getByText(/./)
    .or(sel(".captures b"))
    .first()
    .waitFor();
  assert.equal(await sel(".captures b").first().innerText(), "+1");
  await sel(".compare b").waitFor({ timeout: 90000 });
  await snap("variation");
  const fen = () => sel(".surface").getAttribute("data-fen");
  const fork = await fen();
  await click("Undo");
  assert.notEqual(await fen(), fork);
  await click("Redo");
  assert.equal(await fen(), fork);
  await click("First");
  await sq(5, 2);
  await sq(5, 4);
  assert.equal(await sel(".sequence button").count(), 3);
  await click("Last");
  assert.equal(await fen(), fork);
  await click("Undo");
  await sq(7, 1);
  await sq(6, 3);
  await sel(".sequence").getByText("Nf3").waitFor();
  assert.notEqual(await fen(), fork);
  const alternative = await fen();
  await sel(".otherLines summary").click();
  await sel(".otherLines button").click();
  assert.equal(await fen(), fork);
  assert.equal(await sel(".compare b").count(), 1);
  await sel(".otherLines button").click();
  assert.equal(await fen(), alternative);
  await click("Undo");
  await click("Redo");
  await sel(".compare b").waitFor({ timeout: 90000 });
  await click("Game overview");
  await click("Move review");
  assert.equal(await sel(".sequence button").count(), 3);
  await click("Save line");
  await click("Return to game");
  await click("Next move");
  await click("Bookmark position");
  await sel('aside select[aria-label="Analysis depth"]').selectOption("9");
  await click("Analyze game");
  await sel(".engine small")
    .filter({ hasText: /Position [2-9]/ })
    .waitFor({ timeout: 170000 });
  await sel(".review .calculation").waitFor();
  await click("Game overview");
  await sel(".overview .calculation").waitFor();
  await snap("calculating");
  await click("Move review");
  await click("Stop");
  await p.reload();
  await ready();
  await click("Resume");
  await waitDone();
  await click("Game overview");
  await snap("overview");
  assert.equal(await sel(".moveDot").count(), 33);
  await sel(".chart svg").hover({ position: { x: 57, y: 3 } });
  await sel(".momentHint").waitFor();
  assert.match(
    await sel(".momentHint").innerText(),
    /^[+−-]?(M\d+|\d+\.\d\d)$/,
  );
  await snap("keychart");
  const dot = async () => {
    const r = await sel(".keyDot").first().boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  await p.mouse.click(...(await dot()));
  await sel(".insight").waitFor();
  await p.mouse.move(0, 0);
  await sel(".momentHint").waitFor({ state: "hidden" });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await p.touchscreen.tap(...(await dot()));
  await sel(".momentHint").waitFor({ state: "hidden" });
  await snap("keymobile");
  await p.setViewportSize({ width: 1366, height: 850 });
  await click("First");
  await click("Next move");
  await click("Game overview");
  assert.equal(
    (await sel(".report td button").allTextContents()).reduce(
      (n, x) => n + Number(x),
      0,
    ),
    33,
  );
  await click("Move review");
  assert.equal(await sel(".bestChoice").count(), 0);
  await click("More actions");
  await btn("Retry").waitFor();
  await click("More actions");
  await click("Preferences");
  await p
    .getByLabel("Recommendations", { exact: false })
    .first()
    .selectOption("Always visible");
  await click("Done");
  const stable = await sel(".surface").boundingBox();
  await sel(".surface svg.cg-shapes line")
    .first()
    .waitFor({ state: "attached" });
  assert.equal(await sel(".insideAnalysis").count(), 0);
  await sel(".toggleAnalysis").click();
  await sel(".insideAnalysis .bestChoice").waitFor();
  assert.deepEqual(await sel(".surface").boundingBox(), stable);
  await sel(".toggleAnalysis").click();
  await snap("compact");
  if (await btn("Next key moment").count()) {
    await click("Next key moment");
    if (await sel(".advance").filter({ hasText: "Skip" }).count()) {
      await p.waitForFunction(
        () => document.querySelector(".surface").dataset.fen.split(" ")[5] >= 2,
      );
      await click("Next key moment");
    }
    await click("First");
    await click("Next move");
  }
  const position = async () =>
    p.evaluate(() => [
      document.querySelector(".surface").dataset.fen,
      document.querySelector(".surface").dataset.grade,
      document.querySelector(".coachNote").dataset.grade,
      document.querySelector(".meter b").innerText,
      document.querySelector(".coachNote em").innerText,
    ]);
  const pos = await position();
  assert.equal(pos[1], pos[2]);
  assert.equal(pos[3], pos[4]);
  await click("Next move");
  await click("Previous move");
  assert.deepEqual(await position(), pos);
  await click("Best");
  await click("Show on board");
  await sel(".surface svg.cg-shapes line").waitFor({ state: "attached" });
  await click("Return to game");
  await click("Next move");
  assert.equal(await sel(".bestChoice").count(), 0);
  await p.getByText("More · Engine depth").click();
  await click("Deepen before");
  await waitDone();
  await click("Library");
  const download = p.waitForEvent("download");
  await click("Backup");
  const file = await (await download).path();
  const backup = JSON.parse(fs.readFileSync(file));
  const old = [0, 1].map((k) => {
    const rows = backup.games[0].s
      .slice(1)
      .map((b, j) => {
        const a = backup.games[0].s[j],
          chance = (c) => 100 / (1 + Math.exp(-c / 280)),
          c = new Chess();
        c.loadPgn(backup.games[0].pgn);
        return a.line[0] === c.history()[j]
          ? 100
          : 100 *
              Math.exp(
                -Math.max(0, (j % 2 ? -1 : 1) * (chance(a.cp) - chance(b.cp))) /
                  18,
              );
      })
      .filter((_, j) => j % 2 === k);
    return rows.reduce((a, b) => a + b, 0) / rows.length;
  });
  console.log("Same position comparison", old, backup.games[0].accuracy);
  assert(backup.games[0].marks.length && backup.games[0].lines.length);
  assert(backup.games[0].s[1].second);
  const ann = p.waitForEvent("download");
  await click("Annotated PGN");
  const chess = new Chess();
  chess.loadPgn(fs.readFileSync(await (await ann).path(), "utf8"));
  assert.equal(chess.history().length, 33);
  await click("Review");
  await load(game);
  await waitDone();
  await click("Last");
  await snap("review2");
  await sel(".insight")
    .filter({ hasText: /Checkmate/ })
    .waitFor();
  await load(game);
  await waitDone();
  await click("Library");
  assert.equal(await btn("Delete").count(), 2);
  p.once("dialog", (d) => d.accept());
  await sel(".collection article")
    .filter({ hasText: "Morphy" })
    .getByText("Delete")
    .click();
  await sel(".file input").setInputFiles(file);
  await p.getByText(/Backup merged/).waitFor();
  assert.equal(await btn("Delete").count(), 2);
  await click("Progress");
  await snap("progress");
  await click("Training");
  await snap("training");
  if (await btn("Solve").count()) {
    await btn("Solve").first().click();
    await click("Hint");
    await click("Show line");
    await sel(".practice").getByText("Close").click();
    console.log("Training passed");
  }
  await click("Review");
  await ready();
  await p.getByText(/Cached/).waitFor({ timeout: 150000 });
  await p.evaluate(async () => {
    const { scope } = await navigator.serviceWorker.ready;
    const name = (await caches.keys()).find((k) =>
      k.startsWith("rook:" + scope),
    );
    const cache = await caches.open(name);
    if (!(await cache.delete(new URL("index.html", scope))))
      throw Error("index missing");
  });
  await p.reload();
  await ready();
  await p.getByText(/Cached/).waitFor({ timeout: 150000 });
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  if (!process.argv[2]) server.close();
  await p.context().setOffline(true);
  await p.reload();
  await ready();
  await click("Library");
  await click("Ada vs Sam");
  await click("Move review");
  await click("Last");
  await sel(".insight")
    .filter({ hasText: /Checkmate/ })
    .waitFor();
  await click("Previous move");
  await sel(".saveState").filter({ hasText: /Saved/ }).waitFor();
  await p.reload();
  await ready();
  assert.match(await sel(".currentMove").textContent(), /g4/);
  await btn("Reanalyze").waitFor();
  await click("Next move");
  await sel(".insight")
    .filter({ hasText: /Checkmate/ })
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: mobile, desktop, material, variation, stop/reload/resume, deeper, export, restore, duplicate and offline saved game",
  );
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(0, 560));
  await snap("failure");
  throw e;
} finally {
  await profile?.close();
  await browser.close();
  server.close();
}
