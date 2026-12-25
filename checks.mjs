import assert from "node:assert/strict";
export async function checks(browser, url) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1366, height: 850 },
  });
  const p = await context.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const btn = (name) => p.getByRole("button", { name, exact: true }),
    click = (name) => btn(name).click(),
    by = (x) => p.locator(x);
  p.setDefaultTimeout(12000);
  const pgn =
    '[Event "Test"]\n[Site "Chess.com"]\n[White "Tester"]\n[Black "Sample"]\n[Result "0-1"]\n[TimeControl "300"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
  let count = 0;
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
  };
  await p.route("https://api.chess.com/**", async (r) => {
    const game = {
      rules: "chess",
      end_time: Math.floor(Date.now() / 1000),
      pgn,
    };
    count++;
    await r.fulfill({
      headers,
      json: {
        games: [
          game,
          game,
          {
            ...game,
            pgn: pgn.replaceAll("0-1", "*").replace("Tester", "Live"),
          },
          { ...game, rules: "chess960", pgn: pgn.replace("Tester", "Other") },
          { ...game, pgn: pgn.replace("Tester", "Tester2") },
        ],
      },
    });
  });
  await p.route("https://lichess.org/**", async (r) => {
    const game = {
      variant: "standard",
      lastMoveAt: Number(new URL(r.request().url()).searchParams.get("until")),
      status: "mate",
      pgn: pgn
        .replace("Tester", "Another")
        .replace("Chess.com", "https://lichess.org/abc12345"),
    };
    await r.fulfill({
      headers,
      contentType: "application/x-ndjson",
      body: [
        game,
        {
          ...game,
          status: "started",
          pgn: game.pgn.replace("Another", "Live"),
        },
      ]
        .map((x) => JSON.stringify(x))
        .join("\n"),
    });
  });
  try {
    await p.goto(url);
    await by(".surface").waitFor();
    await by('aside select[aria-label="Analysis depth"]').selectOption("9");
    await btn("Show idea").waitFor();
    await click("Show idea");
    await by("svg.ideas").waitFor();
    await click("Hide idea");
    const original = await by(".surface").getAttribute("data-fen");
    await click("Profiles");
    async function add(site, name) {
      await p.getByLabel("Provider", { exact: true }).selectOption(site);
      await p.getByLabel("Public username").fill(name);
      await click("Add profile");
    }
    await add("Chess.com", "sample");
    await add("Lichess", "sample");
    await add("Chess.com", "other");
    assert.equal(await by(".accounts article").count(), 3);
    await by(".accounts article input").first().check();
    await by(".accounts article input").nth(1).check();
    await by(".accounts")
      .getByText(/checked \d/)
      .waitFor();
    await click("All accounts");
    await click("Done");
    await btn("Later").waitFor();
    assert.equal(await by(".surface").getAttribute("data-fen"), original);
    await click("Later");
    await by(".arrival").getByText("Review ready").waitFor({ timeout: 160000 });
    assert.equal(await by(".surface").getAttribute("data-fen"), original);
    await click("Review now");
    await btn("Reanalyze").waitFor({ timeout: 150000 });
    await click("Later");
    await click("Library");
    await click("My Reviews");
    await btn("Delete").nth(2).waitFor({ timeout: 150000 });
    assert.equal(await btn("Delete").count(), 3);
    assert(count > 0);
    await click("Profiles");
    await click("Lichess · sample");
    await click("Done");
    await click("My Reviews");
    assert.equal(await btn("Delete").count(), 1);
    await click("Another vs Sample");
    await click("Move review");
    await click("Last");
    assert.equal(
      await by(".player")
        .last()
        .innerText()
        .then((x) => x.includes("Sample")),
      true,
    );
    await click("Previous move");
    const grade = () =>
      p.evaluate(() => {
        const board = document.querySelector(".surface"),
          box = document.querySelector(".coachNote");
        return [
          board.dataset.grade,
          box.dataset.grade,
          getComputedStyle(board.querySelector("square.last-move"))
            .backgroundColor,
          getComputedStyle(box).backgroundColor,
          document.querySelector(".meter b").innerText,
          box.querySelector("em").innerText,
        ];
      });
    const before = await grade();
    console.log("Fool's mate", before);
    assert.equal(before[0], "Blunder");
    assert.equal(before[1], before[0]);
    assert.equal(before[4], before[5]);
    await click("Next move");
    const mate = await grade();
    assert.notEqual(mate[2], before[2]);
    assert.notEqual(mate[3], before[3]);
    await p.keyboard.press("ArrowLeft");
    assert.deepEqual(await grade(), before);
    await click("Last");
    const second = await p.context().newPage();
    await second.goto(url);
    await second
      .getByText("View only", { exact: true })
      .waitFor({ timeout: 10000 });
    await second.close();
    await click("Profiles");
    await click("Pause monitoring");
    await click("Done");
    await by(".saveState").filter({ hasText: /Saved/ }).waitFor();
    await p.reload();
    await by(".surface").waitFor();
    await click("Profiles");
    assert.equal(await by(".accounts article").count(), 3);
    await btn("Resume monitoring").waitFor();
    await click("Done");
    // Simulate the previous production schema using only this isolated profile.
    await by(".saveState").filter({ hasText: /Saved/ }).waitFor();
    await p.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open("keyval-store");
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("keyval", "readwrite");
            const store = tx.objectStore("keyval");
            const key = "rook1" + location.pathname + ":index",
              read = store.get(key);
            read.onsuccess = () => {
              const index = read.result;
              delete index.links;
              delete index.activeId;
              delete index.paused;
              index.profile = { name: "sample", ratings: { rapid: 1350 } };
              index.options.lichess = "second";
              index.options.sync = true;
              store.put(index, key);
            };
            tx.oncomplete = () => {
              db.close();
              resolve(true);
            };
            tx.onabort = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        }),
    );
    await p.reload();
    await by(".surface").waitFor();
    await click("Profiles");
    assert.equal(await by(".accounts article").count(), 2);
    assert.equal(await by(".accounts input:checked").count(), 0);
    await click("All accounts");
    await click("Done");
    await click("Library");
    await click("My Reviews");
    assert.equal(await btn("Delete").count(), 3);
    await click("Review");
    await by("header .primary").click();
    await by("dialog[open] textarea").fill(pgn.replaceAll("0-1", "*"));
    await click("Import & analyze");
    await by("dialog[open]")
      .getByText(/finished standard game with a final/)
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS: multi-provider queue, duplicate, variant, unfinished game, scope, orientation and saved reviews",
    );
  } catch (e) {
    console.log((await by("body").innerText()).slice(0, 420));
    throw e;
  } finally {
    await context.close();
  }
}
