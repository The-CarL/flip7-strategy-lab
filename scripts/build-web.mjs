import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const output = new URL("../dist/", import.meta.url);
const fromRoot = path => new URL(path, new URL("../", import.meta.url));
const readJson = async path => JSON.parse(await readFile(fromRoot(path), "utf8"));
const [league, flip] = await Promise.all([
  readJson("reports/results.json"), readJson("reports/flip-three/results.json"),
]);

const main = league.panels.find(panel => panel.name === "Four-player primary");
const examples = [
  ["behind", "Behind a banked score of 200 or more", set => set.contextRows.find(row => row.context === "Behind a banked score of at least 200")],
  ["low", "Zero numbers or one low number", set => set.rows.find(row => row.band.startsWith("0–1") && !row.shield)],
  ["high", "One high number, no Second Chance", set => set.rows.find(row => row.band.startsWith("1 high") && !row.shield)],
  ["middle", "Two or three numbers, no Second Chance", set => set.rows.find(row => row.band === "2–3" && !row.shield)],
  ["full", "Four or five numbers, no Second Chance", set => set.rows.find(row => row.band === "4–5" && !row.shield)],
  ["shield", "Two or three numbers with Second Chance", set => set.rows.find(row => row.band === "2–3" && row.shield)],
  ["six", "Six numbers with Second Chance", set => set.rows.find(row => row.band === "6" && row.shield)],
];

const cases = flip.situations.map((set, i) => ({
  label: i === 0 ? "Primary" : "Confirmation",
  rows: Object.fromEntries(examples.map(([key, label, locate]) => {
    const row = locate(set);
    if (!row) throw new Error(`Missing published decision group: ${key}`);
    return [key, { label, decisions: row.decisions, selfWin: row.selfWin,
      opponentWin: row.opponentWin, winDifference: row.winDifference }];
  })),
}));
const featured = cases[1].rows.behind;
const pct = score => (score * 100).toFixed(1);
let homepage = await readFile(fromRoot("web/index.html"), "utf8");
homepage = homepage.replaceAll("{{DECISIONS}}", flip.situations.reduce((n, set) => n + set.decisions, 0).toLocaleString("en-US"))
  .replaceAll("{{PASS_WIN}}", pct(featured.opponentWin))
  .replaceAll("{{TAKE_WIN}}", pct(featured.selfWin));

await mkdir(output, { recursive: true });
await Promise.all([
  build({
    absWorkingDir: new URL("../", import.meta.url).pathname,
    entryPoints: ["web/app.ts", "web/worker.ts"], outdir: new URL("assets/", output).pathname,
    format: "esm", platform: "browser", target: "es2022", bundle: true, minify: true,
  }),
  writeFile(new URL("index.html", output), homepage),
  writeFile(new URL("benchmarks.json", output), JSON.stringify({
    benchmark: {
      games: main.games,
      rows: ["count-ev", "mlp-round", "watch-high"].map(name => main.rows.find(row => row.name === name)),
    },
    cases,
  })),
  ...["research.html", "style.css", "icon.png"].map(file => cp(fromRoot("web/" + file), new URL(file, output))),
  cp(fromRoot("models/trained.json"), new URL("models.json", output)),
  cp(fromRoot("docs/tabletop.pdf"), new URL("tabletop.pdf", output)),
]);
