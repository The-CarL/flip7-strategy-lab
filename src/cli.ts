import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { gzipSync } from "node:zlib";
import { mixSeed } from "./cards.ts";
import { generate, getPolicy, league, match, summarize } from "./experiments.ts";
import type { MatchBlock, Panel } from "./experiments.ts";
import { FLIP_PREFERENCES } from "./flip-three.ts";
import { summarizeCases } from "./flip-three-study.ts";
import type { CasePanel, FlipCase } from "./flip-three-study.ts";
import { Game } from "./game.ts";
import type { Event } from "./game.ts";
import { FEATURES } from "./models.ts";
import { loadModels } from "./model-file.ts";
import { BASE_POLICIES, TABLETOP } from "./strategies.ts";

type Protocol = {
  training: { seed: number; matches: number; worlds: number; fitSeed: number };
  development: Panel;
  panels: Panel[];
  policies: string[];
  comparisons: [string, string][];
};

type FlipProtocol = { panels: Array<Panel & { policies: string[] }>; situations: CasePanel[] };

const command = process.argv[2];
const { values } = parseArgs({
  args: process.argv.slice(3),
  options: {
    seed: { type: "string" }, matches: { type: "string" }, worlds: { type: "string" },
    blocks: { type: "string" }, players: { type: "string" }, dealer: { type: "string" },
    agents: { type: "string" }, opponents: { type: "string" }, out: { type: "string" },
    models: { type: "string", default: "models/trained.json" },
    protocol: { type: "string" },
  },
});

const protocolPath = values.protocol ??
  (command === "flip-three-study" ? "reports/flip-three/protocol.json" : "reports/protocol.json");

function integer(value: string | undefined, fallback: number, min = 0): number {
  const number = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(number) || number < min) throw new Error(`Expected an integer >= ${min}: ${value}`);
  return number;
}

function save(path: string, contents: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

function emit(value: unknown): void {
  const data = JSON.stringify(value, null, 2) + "\n";
  if (values.out) save(values.out, data);
  else process.stdout.write(data);
}

function modelsFor(names: readonly string[]) {
  return names.some(name => !Object.hasOwn(BASE_POLICIES, name.replace(/-flip-(self|other|rule|risk)$/, "")))
    ? loadModels(values.models) : undefined;
}

function pairedComparisons(names: string[]): [string, string][] {
  return names.flatMap((name, i) => names.slice(i + 1).map(other => [name, other] as [string, string]));
}

function digest(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function runWorker<Result>(data: object): Promise<Result> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./study-worker.ts", import.meta.url), {
      workerData: { ...data, models: values.models },
    });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", code => {
      if (code) reject(new Error(`Worker exited with code ${code}`));
    });
  });
}

async function study(protocol: Protocol) {
  const output = values.out ?? "work/study";
  const dev = league(protocol.development, TABLETOP);
  const selection = summarize(protocol.development, TABLETOP, dev, []);
  const nominee = [...selection.rows].sort((a, b) => b.win.mean - a.win.mean)[0].name;
  const comparisons = protocol.comparisons.map(([a, b]) => (
    [a, b === "tabletop-nominee" ? nominee : b] as const
  ));

  process.stderr.write(`Development selected ${nominee}. Running ${protocol.panels.length} held-out panels.\n`);
  const panels = await Promise.all(protocol.panels.map(async panel => {
    const blocks = await runWorker<MatchBlock[]>({ panel, names: protocol.policies });
    const summary = summarize(panel, protocol.policies, blocks, comparisons);
    process.stderr.write(`${panel.name}: ${summary.games.toLocaleString("en-US")} matches\n`);
    return { summary, blocks };
  }));

  const summary = {
    inputs: { protocolSha256: digest(protocolPath), modelsSha256: digest(values.models) },
    nominee, selection, panels: panels.map(panel => panel.summary),
  };
  save(join(output, "results.json"), JSON.stringify(summary, null, 2) + "\n");
  save(join(output, "seed-blocks.json.gz"), gzipSync(JSON.stringify({
    development: dev, panels: panels.map(panel => panel.blocks),
  })));
}


async function flipThreeStudy(protocol: FlipProtocol) {
  const output = values.out ?? "work/flip-three";
  const casesTask = Promise.all(protocol.situations.map(async situations => {
    const cases = await runWorker<FlipCase[]>({ situations });
    process.stderr.write(`Compared ${cases.length.toLocaleString("en-US")} optional Flip Three decisions from seed ${situations.seed}.\n`);
    return cases;
  }));
  const panelsTask = Promise.all(protocol.panels.map(async panel => {
    const names = panel.policies.flatMap(name => [name, ...FLIP_PREFERENCES.map(pref => `${name}-flip-${pref}`)]);
    const comparisons = panel.policies.flatMap(name => [
      [`${name}-flip-self`, `${name}-flip-other`],
      [`${name}-flip-rule`, `${name}-flip-other`],
      [`${name}-flip-risk`, `${name}-flip-other`],
      [`${name}-flip-rule`, name],
      [`${name}-flip-risk`, name],
    ] as const);
    const blocks = await runWorker<MatchBlock[]>({ panel, names });
    const summary = summarize(panel, names, blocks, comparisons);
    process.stderr.write(`${panel.name}: ${summary.games.toLocaleString("en-US")} matches\n`);
    return { summary, blocks };
  }));
  const [cases, panels] = await Promise.all([casesTask, panelsTask]);
  save(join(output, "results.json"), JSON.stringify({
    inputs: { protocolSha256: digest(protocolPath), modelsSha256: digest(values.models) },
    panels: panels.map(item => item.summary),
    situations: protocol.situations.map((panel, index) => ({
      seed: panel.seed, sourceMatches: panel.matches, decisions: cases[index].length,
      continuations: 2 * cases[index].length * panel.worlds,
      ...summarizeCases(cases[index], panel.tables.length),
    })),
  }, null, 2) + "\n");
  save(join(output, "seed-blocks.json.gz"), gzipSync(JSON.stringify({
    panels: panels.map(item => item.blocks), situations: cases,
  })));
}

switch (command) {
  case "replay": {
    const names = (values.agents ?? "bank-four,bank-30,watch-high,count-ev").split(",");
    const seed = integer(values.seed, 42);
    const dealer = integer(values.dealer, 0);
    const events: Event[] = [];
    const artifact = modelsFor(names);
    const policies = names.map(name => getPolicy(name, artifact));
    const game = Game.start({ players: names.length, seed, dealer, trace: event => events.push(event) });
    emit({ seed, names, dealer, result: match(game, policies, mixSeed(seed, 0xca17)), events });
    break;
  }
  case "tournament": {
    const names = (values.agents ?? "bank-four,bank-30,watch-high,count-ev").split(",");
    const players = integer(values.players, 4, 3);
    const opponents = (values.opponents ?? "bank-four,bank-30,watch-high").split(",");
    const panel = {
      name: "Custom tournament", players, opponents: [opponents], seed: integer(values.seed, 7000000),
      blocksPerLineup: integer(values.blocks, 256, 1),
    };
    const blocks = league(panel, names, modelsFor([...names, ...opponents]));
    emit({ panel, summary: summarize(panel, names, blocks, pairedComparisons(names)), blocks });
    break;
  }
  case "generate": {
    const protocol: Protocol = JSON.parse(readFileSync(protocolPath, "utf8"));
    const seed = integer(values.seed, protocol.training.seed);
    const matches = integer(values.matches, protocol.training.matches, 1);
    const worlds = integer(values.worlds, protocol.training.worlds, 1);
    const examples = generate(seed, matches, worlds);
    const data = JSON.stringify({ features: FEATURES, seed, matches, worlds, examples }) + "\n";
    const out = values.out ?? "work/examples.json.gz";
    save(out, out.endsWith(".gz") ? gzipSync(data) : data);
    process.stderr.write(`Wrote ${examples.length} decisions from ${matches} source matches to ${out}\n`);
    break;
  }
  case "study": {
    const protocol: Protocol = JSON.parse(readFileSync(protocolPath, "utf8"));
    await study(protocol);
    break;
  }
  case "flip-three-study": {
    const protocol: FlipProtocol = JSON.parse(readFileSync(protocolPath, "utf8"));
    await flipThreeStudy(protocol);
    break;
  }
  default:
    throw new Error("Choose replay, tournament, generate, study, or flip-three-study.");
}
