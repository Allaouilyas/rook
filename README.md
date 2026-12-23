# Rook

## Exploring moves

In Moves, use the arrows or Play to step through the game. Drag a piece or click its starting square and destination to start a legal variation. Undo and Redo move along that line. Return to game discards the temporary line without changing the saved review. Show on board rewinds to just before the played move and draws the engine's preferred move. Show best line plays that move and queues the continuation. The arrow in the normal position shows the best reply. The meter always scores from White's side, including after flipping the board. Mate distances use M. Engine searches run locally in Web Workers. A separate single-thread worker handles exploration, which can increase memory use during a review.

The coach describes checks, immediate attacks, material changes and short engine continuations using chess.js. These are observations about a particular search line, not proof that every continuation has the same outcome. Chess clocks and approximate time spent appear when the PGN supplies clock comments and a supported time control. Sound is synthesized locally after user interaction. The mute preference is stored on the device.

## Browsing older games

Link a public Chess.com username, then open Game archive. Choose an available month or enter a month and click Load month. Search by opponent or date and filter by speed and result. Successfully fetched months are cached in IndexedDB for offline fallback. Unlinking clears the active profile but leaves local archives and games on this device. Clear site data to remove everything. When browser requests are unavailable, open a monthly PGN export in the same dialog. Multi-game files should contain a standard Event tag for each game. Only completed standard games are shown. Select a game to review it.

## Performance and practice

After a review, Summary compares both players. Click a nonzero count to cycle through those moves. Review key moves prioritizes the saved player's critical decisions. Under Moves, Retry move opens a legal board before the move. Show line steps through the engine alternative.

Link Chess.com stores a public username locally. Refresh retrieves public rapid, blitz, bullet and daily ratings via /pub/player/{username}/stats. If requests fail, paste the public stats JSON in the profile panel or use PGN ratings. This is not an authenticated login. Unlink removes the saved profile, retaining imported games. Matching by name alone can misidentify a player. Time controls are inferred from the base plus 40 increments.

Rating at play comes from PGN tags. The optional current rating is a separate snapshot. Rook estimates game strength after eight non-book moves per player. Accuracy averages 100 exp(−loss/18) where loss is in percentage points and the top engine move has zero loss. For non-book mean accuracy Q and rating R, the estimate is R + 24(Q − 60 − R/90). Without a rating it uses 1500 + 42(Q − 77). Results are rounded to 50 and bounded to 100–3200. These coefficients are uncalibrated heuristics, not a validated Elo predictor or Chess.com scores.

The small opening list marks matching sound moves as Book. Great and Miss use consecutive position swings to detect successful conversions and missed opportunities. Phases use a ten-move opening and a material threshold for the endgame. See report.tsx for definitions. Average centipawn loss excludes mate positions. Review concepts informed by [Chess.com classifications](https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant-etc), [accuracy](https://support.chess.com/en/articles/8708970-how-is-accuracy-in-analysis-determined) and [game rating](https://support.chess.com/en/articles/10773754-how-is-game-rating-calculated-in-game-review).

A local chess analysis studio for desktop and mobile browsers. Open a finished standard chess game, step through moves with the arrow keys, flip the board or click the evaluation graph. The green arrow suggests the next move in the displayed position. Each import starts a review. Choose a saved game from the header. Stop cancels the search and keeps partial results. Analyzing again restarts from the beginning.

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

This serves dist at /rook/, probes both public APIs (diagnostic only), runs the Opera Game at depth 9, reopens the cached page, then disconnects and analyzes again. It checks category counts, line playback, local username linking and PGN ratings. Set EDGE=1 to use installed Microsoft Edge. Test a published deployment using

    node test.mjs https://OWNER.github.io/REPOSITORY/

In Firefox and Edge also check the initial review, reload, network disconnection, move navigation, preferences and library persistence manually. Use a fresh profile for first-visit testing.

## Engine and storage

React, TypeScript and Vite bundle the interface. Chessground displays positions and chess.js validates the PGN main line. Stockfish 18 runs locally in a dedicated worker. Depth 9 is a quick check. Use 14 or higher for review and 18 or 22 for difficult games. Deep searches can be slow. A 180-second timeout per command prevents indefinite stalls. Scores are from White’s perspective in pawns or moves to mate. M0 denotes checkmate.

GitHub Pages cannot directly configure COOP and COEP. On HTTPS or localhost a scoped service worker caches the shell and both full WASM engines (about 226 MB combined). Wait for Cached, then reload for cross-origin isolation. The first visit normally uses one thread. Isolated pages with SharedArrayBuffer use up to four threads, reserving a logical core where possible. A failed threaded search retries with one thread. Offline use depends on available browser storage. Clearing site data or eviction can remove the cache and IndexedDB history, preferences and results. Keep original PGNs. Other apps on the same origin may access browser storage.

## Imports

Enter a public username to request the latest finished game via https://lichess.org/api or the latest standard game in the most recent Chess.com public monthly archive via https://api.chess.com/pub . Only the requested provider receives the username. Requests depend on public availability, browser CORS rules and provider limits. There is no proxy or account login. If blocked, download one game from its analysis or share/export menu, then select the PGN file or paste the notation and click Import & analyze. Rook is independent of Chess.com and Lichess. Use only for post-game analysis.

## Interpretation

The graph maps centipawns c to 100 / (1 + exp(-c/280)). This is a display heuristic, not a calibrated probability. A first-choice move is Best. Other moves losing under 2, 5, 10 or 20 points from the mover’s perspective are Excellent, Good, Inaccuracy or Mistake respectively. Larger losses are Blunders. Searches at adjacent positions can disagree. Mate scores saturate the graph.

Brilliant flags selected best moves from depth 14 with a legal capture by a cheaper piece, at least two pawns of offered value net of the initial capture, a competitive resulting score and limited evaluation loss. Forced moves, promotions and already overwhelming advantages are excluded. This detects potential sacrifices. It can miss sacrifices or flag temporary offers that are easily recaptured. Explanations use actual checks, captures, engine preferences and predicted continuations. No proprietary grading model or language service is used.

## Licensing

GPL version 3. See LICENSE. The build generates notices.txt with license texts, credits and source locations. Keep the source repository public when distributing the site. Stockfish.js and Chessground use GPL terms. Chess pieces by Colin M. L. Burnett. React, React DOM, scheduler and idb-keyval use MIT terms and chess.js uses BSD-2-Clause.
