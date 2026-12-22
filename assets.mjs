import fs from "node:fs";
const list = [
  "notices.txt",
  "index.html",
  ...fs.readdirSync("dist/assets").map((x) => "assets/" + x),
];
const source = process.env.GITHUB_SERVER_URL
  ? process.env.GITHUB_SERVER_URL +
    "/" +
    process.env.GITHUB_REPOSITORY +
    "/tree/" +
    process.env.GITHUB_SHA
  : "See accompanying repository";
fs.writeFileSync(
  "dist/notices.txt",
  [
    "Rook — GPL v3. Source: " + source,
    "Stockfish.js 18.0.8 GPL v3, Stockfish developers and Nathan Rugg. Corresponding source and build scripts: https://github.com/nmrugg/stockfish.js/tree/93c994592dcf3b4b21052ab925e9b534df9c0918",
    "Chessground 10.5.0 GPL v3, Lichess contributors. https://github.com/lichess-org/chessground",
    "Pieces by Colin M.L. Burnett (Cburnett), GPL. https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces",
    fs.readFileSync("LICENSE", "utf8"),
    ...["react", "react-dom", "scheduler", "chess.js", "idb-keyval"].map(
      (n) =>
        n +
        "\n" +
        fs.readFileSync(
          "node_modules/" +
            n +
            "/" +
            (n === "idb-keyval" ? "LICENCE" : "LICENSE"),
          "utf8",
        ),
    ),
  ].join("\n\n"),
);
for (const name of fs
  .readdirSync("node_modules/stockfish/bin")
  .filter((x) => /^stockfish-18(-single)?\.(js|wasm)$/.test(x))) {
  fs.copyFileSync("node_modules/stockfish/bin/" + name, "dist/" + name);
  list.push(name);
}
if (list.filter((x) => x.endsWith(".wasm")).length !== 2)
  throw Error("Missing engine");
fs.writeFileSync(
  "dist/sw.js",
  "const files=" + JSON.stringify(list) + ";\n" + fs.readFileSync("worker.js"),
);
