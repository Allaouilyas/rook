import fs from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
function icon(size) {
  const uint = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  };
  const chunk = (type, data) => {
    const content = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([uint(data.length), content, uint(crc32(content))]);
  };
  const pixels = Buffer.alloc((size * 3 + 1) * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = Math.abs(i / size - 0.5),
        y = j / size;
      const rook =
        y > 0.2 &&
        y < 0.8 &&
        ((y < 0.39 && x < 0.25 && (y > 0.295 || x < 0.05 || x > 0.15)) ||
          (y > 0.39 && y < 0.655 && x < 0.141 + (y - 0.39) * 0.12) ||
          (y >= 0.655 && x < 0.212) ||
          (y > 0.726 && x < 0.26));
      pixels.writeUIntBE(
        rook ? 0xb8e785 : 0x1c201f,
        j * (size * 3 + 1) + 1 + i * 3,
        3,
      );
    }
  const src = "rook-" + size + ".png";
  fs.writeFileSync(
    "dist/" + src,
    Buffer.concat([
      Buffer.from("89504e470d0a1a0a", "hex"),
      chunk(
        "IHDR",
        Buffer.concat([uint(size), uint(size), Buffer.from([8, 2, 0, 0, 0])]),
      ),
      chunk("IDAT", deflateSync(pixels)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
  return { src, sizes: size + "x" + size, type: "image/png" };
}
const icons = [192, 512].map(icon);
fs.writeFileSync(
  "dist/manifest.webmanifest",
  JSON.stringify({
    name: "Rook Chess Studio",
    short_name: "Rook",
    display: "standalone",
    scope: "./",
    start_url: "./",
    theme_color: "#1c201f",
    background_color: "#1c201f",
    icons,
  }),
);
fs.writeFileSync(
  "dist/index.html",
  fs
    .readFileSync("dist/index.html", "utf8")
    .replace(
      "</head>",
      '<link rel="manifest" href="./manifest.webmanifest"><link rel="icon" href="./rook-192.png"></head>',
    ),
);
const list = [
  "manifest.webmanifest",
  ...icons.map((x) => x.src),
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
    "Opening names and lines: lichess-org/chess-openings (CC0 1.0), https://github.com/lichess-org/chess-openings",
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
