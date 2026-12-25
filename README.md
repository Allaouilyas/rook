# Rook 2.0

[Launch the personal studio](https://allaouilyas.github.io/rook/) · [Published project](https://github.com/Allaouilyas/rook)

## Start a review

Open Profiles in the header, pick Chess.com or Lichess, enter a public username and choose Add profile. Repeat for any other usernames. Choose the profile or All accounts to filter Library, Training and Progress. My Reviews shows completed reviews. Use Game archive with a selected profile to browse older games, or import a standard PGN with matching final result tag and movetext. Manual imports are for completed games only.

### Automatic review

Use the checkbox on each profile to opt in. Existing links migrate with monitoring off. Rook warms the local engine without submitting a position. A background check requests public finished games every 15 seconds in foreground or 20 seconds in background when Chess.com is enabled (60 seconds for Lichess alone), subject to browser throttling and provider caching, with rechecks on wake, rate-limit cooldowns and exponential backoff. Pause monitoring stops new checks. Turning a specific profile off and on sets a new starting time. One tab owns the library in browsers with Web Locks. Additional tabs are temporary viewers until the first tab closes and they reload.

Only eligible games ending after opt-in are queued. Rook analyzes new arrivals in the background, one at a time. Choose Review now to switch games or Later to leave them in Library. Open Profiles for Check now and the latest reported finish time. Returning to the tab or checking manually can also consult the monthly PGN export once a minute. The library shows local start times when UTC timestamps are supplied. Review alerts are optional for the current session. Verify the status in Profiles before relying on automatic detection. Public APIs may be delayed, throttled or blocked, and browsers may suspend a hidden tab. Review latest game and manual PGN import remain available. Never use Rook to analyze an active game.

The watcher uses Chess.com monthly end times and Lichess finished standard games with final statuses, last-move timestamps and PGNs. It rechecks a two-day overlap from the last successful poll. Lichess exports include a further day of start-time overlap. Very late publications, long correspondence games and games ending by timeout after a long gap can require manual import. See the [Chess.com public API](https://www.chess.com/news/view/published-data-api), [fair-play rules](https://www.chess.com/legal/fair-play) and [Lichess export documentation](https://lichess.org/api#tag/Games/operation/apiGamesUser).

### Learn from a move

Fresh full-game reviews at depth 12+ start with a provisional depth-8 pass. Deeper checks replace preliminary results. Explain expands the coaching text in Standard mode. Show idea draws up to two arrows when the position supports them. Orange indicates an attack, blue a defense, purple a discovered attack and red a possible capture or mating reply. Green remains the engine suggestion. The three-dot menu contains contextual Reply, Line, Retry and Try another actions. More opens selective deepening. Review filters and Next key step through selected decisions. Variations are evaluated in a separate single-thread worker, with provisional then deeper grades. A numeric comparison with the played move appears for a first alternative from the same position when both scores are finite non-mate evaluations.

Tricky is an experimental secondary tag for a sound move when the engine confirms a substantial gap between the two strongest replies. It adds no extra count to the scorecard.

Review completed standard chess games locally in a browser. Import a PGN or choose a public game. Open Game overview for scores, move counts and critical decisions. Move review follows the game using arrow keys, touch controls or the graph. Best shows the recommendation before the played move. Reply evaluates the resulting position. Use Line for continuations. Play legal moves on the board, save an interesting line or bookmark the position. Return to game leaves the original moves intact. Explore preferences for hints, explanation detail and board settings.

## Automatic saving

Library is local to this browser profile, site and path. IndexedDB holds games, engine checkpoints, saved lines, bookmarks, attempts and preferences independently of the application cache. Wait for Saved before closing. Stop retains completed positions. Resume continues incomplete work. Reopening a completed game or importing the same game uses saved results. Deepen individual positions for closer checks.

No manual file is required. Keep on device requests persistent origin storage where supported. The browser can decline. Private windows, clearing site data, or storage pressure may remove data. Use Library → Backup for an optional JSON copy of games and reviews, then Restore in another browser. Preferences are separate. Use one active tab for edits. Public usernames do not sync private reviews. There is no remote login or cloud database in this build. Public profile names are unverified. Unlinking keeps saved games. No existing library is uploaded to GitHub. Backup contains the entire local game library even when filtered. Keep that file private.

Training prioritizes due exercises with clear engine preferences at depth 12 or higher. Progress groups reviewed decisions by player. Suggestions and tactical explanations are heuristic. Book labels use matching prefixes from the Lichess CC0 opening dataset. Great and Brilliant require a checked alternative and a significant evaluation gap. See library.ts, engine.ts and report.tsx for the grading logic. No remote tablebase or proprietary rating model is used.

## Benchmark

After building run node bench.mjs with Edge installed. One local single-thread run on 13 positions of the Opera Game at depth 10 took 5.704 seconds with baseline.ts and 5.910 seconds with search.ts. Both visited 95,992 nodes, agreed on all first moves and returned identical scores. A repeat took 4.464 seconds vs 9 milliseconds using cached scores. Saved scores took 7 milliseconds to reuse. Baseline ran first, so startup and warmup affect timing. This sample did not trigger extra tactical checks. It does not measure strength or predict full-game speed.

The coach describes checks, immediate attacks, material changes and short engine continuations using chess.js. These are observations about a particular search line, not proof that every continuation has the same outcome. Chess clocks and approximate time spent appear when the PGN supplies clock comments and a supported time control. Sound is synthesized locally after user interaction. The mute preference is stored on the device.

## Browsing older games

Choose a public username under Profiles, then open Library → Game archive. Lichess supports manual month selection. Chess.com can also list months. Choose an available month or enter a month and click Load month. Search by opponent or date and filter by speed and result. Successfully fetched months are cached in IndexedDB for offline fallback. Unlinking clears the active profile but leaves local archives and games on this device. Clear site data to remove everything. When browser requests are unavailable, open a monthly PGN export in the same dialog. Multi-game files should contain a standard Event tag for each game. Only completed standard games are shown. Select a game to review it.

## Performance and practice

After a review, Summary compares both players. Click a nonzero count to cycle through those moves. Review key moves prioritizes the saved player's critical decisions. Under Moves, Retry move opens a legal board before the move. Show line steps through the engine alternative.

Link Chess.com stores a public username locally. Refresh retrieves public rapid, blitz, bullet and daily ratings via /pub/player/{username}/stats. If requests fail, paste the public stats JSON in the profile panel or use PGN ratings. This is not an authenticated login. Unlink removes the saved profile, retaining imported games. Matching by name alone can misidentify a player. Time controls are inferred from the base plus 40 increments.

Rating at play comes from PGN tags. The optional current rating is a separate snapshot. Rook estimates game strength after eight non-book moves per player. Each move scores 100 exp(−loss/18) where loss is in percentage points and the top engine move has zero loss. Forced moves do not count. The game score subtracts half the mean plus half the root mean square of move penalties (100 minus each move score) from 100. This weights severe mistakes more than the old simple average. For non-book accuracy Q and rating R, the estimate is R + 24(Q − 60 − R/90). Without a rating it uses 1500 + 42(Q − 77). Results are rounded to 50 and bounded to 100–3200. These coefficients are uncalibrated heuristics, not a validated Elo predictor or Chess.com scores.
## Publish on GitHub Pages

1. Create a free public GitHub repository. Upload the **contents** of this folder at the repository root on main. Include .github/workflows/pages.yml and package-lock.json. Git is recommended because some file pickers hide dot folders. Exclude node_modules and dist.
2. In Settings → Pages choose GitHub Actions as the source. Under Actions → Publish Rook select Run workflow on main if the initial push preceded Pages setup.
3. Open the deployment URL https://OWNER.github.io/REPOSITORY/ with its trailing slash. Future pushes to main rebuild and deploy. Close all older tabs and reopen after a deployment to activate the new cache.

The build copies both full Stockfish binaries from the locked npm package into the Pages artifact. Never commit the generated binaries. The project uses relative paths and no server routes. GitHub Pages bandwidth and storage quotas apply. Heavy public traffic could exceed the free service limits.

## Build and test

Developers need Node 24 and npm. Visitors need only a current browser.

    npm ci
    npm run build
    npm run preview

Use the printed localhost URL. For a clean Chromium integration test run

    npx playwright install chromium --only-shell
    node test.mjs

This serves dist at /rook/ and checks responsive layouts, interactive moves, checkpoints, deeper analysis, backup, restore and offline review. Set EDGE=1 for installed Edge. To check a published site run


    node test.mjs https://OWNER.github.io/REPOSITORY/

In Firefox and Edge also check the initial review, reload, network disconnection, move navigation, preferences and library persistence manually. Use a fresh profile for first-visit testing.

For the complete integration run set CHECKS=1 before starting test.mjs. This adds provider fixtures, migration checks and tab isolation. Set one of EDGE=1, CHROME=1 or FIREFOX=1 in the shell. Install test browsers via npx playwright install chromium firefox for Chrome for Testing and Firefox. Run node fixtures.mjs separately with Edge installed for chess rules, move grades, rate limiting and month rollover. All tests use disposable browser profiles.

## Engine and storage

React, TypeScript and Vite bundle the interface. Chessground displays positions and chess.js validates the PGN main line. Stockfish 18 runs locally in a dedicated worker. Depth 9 is a quick check. Use 14 or higher for review and 18 or 22 for difficult games. Deep searches can be slow. A 300-second timeout per command prevents indefinite stalls. Scores are from White’s perspective in pawns or moves to mate. M0 denotes checkmate.

GitHub Pages cannot directly configure COOP and COEP. On HTTPS or localhost a scoped service worker caches the shell and both full WASM engines (about 226 MB combined). Wait for Cached, then reload for cross-origin isolation. The first visit normally uses one thread. Isolated pages with SharedArrayBuffer use up to four threads, reserving a logical core where possible. A failed threaded search retries with one thread. Offline use depends on available browser storage. Clearing site data or eviction can remove the cache and IndexedDB history, preferences and results. Keep original PGNs. Other apps on the same origin may access browser storage.

## Imports

Enter a public username to request the latest finished game via https://lichess.org/api or the latest standard game in the most recent Chess.com public monthly archive via https://api.chess.com/pub . Only the requested provider receives the username. Requests depend on public availability, browser CORS rules and provider limits. There is no proxy or account login. If blocked, download one game from its analysis or share/export menu, then select the PGN file or paste the notation and click Import & analyze. Rook is independent of Chess.com and Lichess. Use only for post-game analysis.

## Interpretation

The graph maps centipawns c to 100 / (1 + exp(-c/280)). This is a display heuristic, not a calibrated probability. A first-choice move is Best. Other moves losing under 2, 5, 10 or 20 points from the mover’s perspective are Excellent, Good, Inaccuracy or Mistake respectively. Larger losses are Blunders. Searches at adjacent positions can disagree. Mate scores saturate the graph.


## Licensing

GPL version 3. See LICENSE. The build generates notices.txt with license texts, credits and source locations. Keep the source repository public when distributing the site. Stockfish.js and Chessground use GPL terms. Chess pieces by Colin M. L. Burnett. React, React DOM, scheduler and idb-keyval use MIT terms and chess.js uses BSD-2-Clause.

## How to read a deep review

Choose Deep 18 or Depth 22 and run Reanalyze for older reviews. Preview results can change. The full pass uses local Stockfish 18 at the selected depth throughout the game. Rook preselects likely turning points and checks uncertain moves with multiple lines at two extra plies (minimum 12). From depth 14, when a critical move is outside the top two, Rook can search that move separately from the same root. Terminal and forced mate positions have special handling.

Scores are from White's perspective. A loss of 100 cp is one pawn of evaluation from the mover's perspective. Move grades use estimated winning chance lost, so a close alternative can still be excellent. When Rook uses the following position instead, the comparison shows its depth separately. Searches can disagree. These are engine estimates, not proof of perfect play.

Rook stores up to 1,200 local search results from depth 12 in IndexedDB, keyed by engine version, position, reversible history and, for a restricted search, the candidate move. Clearing browser data also removes this cache.

Cloud preview is off by default. If enabled in preferences, Rook can send up to three sampled positions to Lichess and five to StockfishOnline per preview as FEN. Providers see your IP address and those positions. Rook omits game headers and account credentials. Network results can only help the preview. Offline or slow requests never block the local search. Leave this off for private games.

After building, run `node deep.mjs` with Edge installed for a depth-18 tactical and cache test using synthetic preview data.
