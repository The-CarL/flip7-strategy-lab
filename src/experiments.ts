import { Game } from "./game.ts";
import type { Result, View } from "./game.ts";
import { mixSeed, Random } from "./cards.ts";
import { FLIP_PREFERENCES, withFlipPreference } from "./flip-three.ts";
import { features, learnedPolicy } from "./models.ts";
import { BASE_POLICIES } from "./strategies.ts";
import type { Policy } from "./strategies.ts";

type Models = ReturnType<typeof import("./models.ts").parseModels>;

export function getPolicy(name: string, artifact?: Models): Policy {
  for (const preference of FLIP_PREFERENCES) {
    const suffix = `-flip-${preference}`;
    if (name.endsWith(suffix)) return withFlipPreference(getPolicy(name.slice(0, -suffix.length), artifact), preference);
  }
  if (Object.hasOwn(BASE_POLICIES, name)) return BASE_POLICIES[name];
  const model = name.replace(/-targets$/, "");
  if (artifact && Object.hasOwn(artifact.models, model)) {
    return learnedPolicy(artifact.models[model], model !== name);
  }
  throw new Error(`Unknown strategy: ${name}`);
}

function streams(seed: number, players: number): Random[] {
  return Array.from({ length: players }, (_, seat) => new Random(mixSeed(seed, seat)));
}

export function match(game: Game, policies: readonly Policy[], seed: number): Result {
  const rngs = streams(seed, policies.length);
  for (let decision = game.advance(); decision; decision = game.advance()) {
    game.act(policies[decision.seat](game.view(), rngs[decision.seat]));
  }
  return game.result();
}

export type Panel = {
  name: string;
  players: number;
  seed: number;
  blocksPerLineup: number;
  opponents: string[][];
};

export type MatchBlock = {
  seed: number;
  lineup: number;
  outcomes: Record<string, { wins: number; busts: number; flips: number; rounds: number; points: number }>;
};

export function league(
  panel: Panel, names: readonly string[], artifact?: Models,
): MatchBlock[] {
  const { players, opponents, blocksPerLineup } = panel;
  if (!Number.isInteger(blocksPerLineup) || blocksPerLineup < 1 || !opponents.length ||
      new Set(names).size !== names.length || names.length < 1 ||
      opponents.some(lineup => lineup.length !== players - 1)) {
    throw new Error(`Invalid league setup: ${panel.name}`);
  }
  const policies = Object.fromEntries(names.map(name => [name, getPolicy(name, artifact)]));
  const fields = opponents.map(lineup => lineup.map(name => getPolicy(name, artifact)));
  const blocks: MatchBlock[] = [];
  for (const [lineup, field] of fields.entries()) {
    for (let block = 0; block < blocksPerLineup; block++) {
      const seed = panel.seed + lineup * blocksPerLineup + block;
      const order = [...field];
      new Random(mixSeed(seed, 0x6af8)).shuffle(order);
      const outcomes: MatchBlock["outcomes"] = Object.create(null);
      for (const name of names) {
        const tally = { wins: 0, busts: 0, flips: 0, rounds: 0, points: 0 };
        for (let seat = 0; seat < players; seat++) {
          const table = [...order];
          table.splice(seat, 0, policies[name]);
          const result = match(Game.start({ players, seed }), table, mixSeed(seed, 0xca17));
          tally.wins += Number(result.winner === seat);
          tally.busts += result.busts[seat];
          tally.flips += result.flips[seat];
          tally.rounds += result.rounds.length;
          tally.points += result.totals[seat];
        }
        outcomes[name] = tally;
      }
      blocks.push({ seed, lineup, outcomes });
    }
  }
  return blocks;
}

function interval(groups: readonly number[][]): { mean: number; lower: number; upper: number } {
  const size = groups.reduce((sum, group) => sum + group.length, 0);
  const moments = groups.map(group => {
    const n = group.length;
    const mean = group.reduce((sum, value) => sum + value, 0) / n;
    const squared = group.reduce((sum, value) => sum + (value - mean) ** 2, 0);
    return { sum: mean * n, variance: n > 1 ? n * squared / (n - 1) : 0 };
  });
  const mean = moments.reduce((sum, group) => sum + group.sum, 0) / size;
  const error = 1.96 * Math.sqrt(moments.reduce((sum, group) => sum + group.variance, 0)) / size;
  return { mean, lower: mean - error, upper: mean + error };
}

export function summarize(
  panel: Panel, names: readonly string[], blocks: readonly MatchBlock[],
  comparisons: readonly (readonly [string, string])[],
) {
  const byLineup = panel.opponents.map((_, i) => blocks.filter(block => block.lineup === i));
  const gamesPerPolicy = blocks.length * panel.players;
  const rows = names.map(name => {
    const wins = byLineup.map(group => group.map(block => block.outcomes[name].wins / panel.players));
    const tally = blocks.reduce((acc, block) => {
      const result = block.outcomes[name];
      acc.busts += result.busts;
      acc.flips += result.flips;
      acc.rounds += result.rounds;
      acc.points += result.points;
      return acc;
    }, { busts: 0, flips: 0, rounds: 0, points: 0 });
    return {
      name, win: interval(wins),
      byOpponent: wins.map(group => group.reduce((sum, wins) => sum + wins, 0) / group.length),
      bustRate: tally.busts / tally.rounds,
      flipRate: tally.flips / tally.rounds,
      meanFinalPoints: tally.points / gamesPerPolicy,
    };
  });
  const differences = comparisons.map(([first, second]) => ({
    first, second,
    winDifference: interval(byLineup.map(group => group.map(block => (
      (block.outcomes[first].wins - block.outcomes[second].wins) / panel.players
    )))),
  }));
  return {
    name: panel.name, players: panel.players, dealBlocks: blocks.length, gamesPerPolicy,
    games: gamesPerPolicy * names.length, rows, differences,
  };
}

export type TrainingRow = { input: number[]; round: number; match: number };
export type Example = { seed: number; kind: View["decision"]["kind"]; rows: TrainingRow[] };
type Snapshot = { game: Game; view: View };

const SOURCE_POLICIES = ["random", "always-stay", "always-hit", "bank-four", "bank-30", "watch-high",
  "frequency-ev", "count-ev", "count-targets"];
const CONTINUATIONS = ["bank-four", "bank-30", "watch-high", "frequency-ev", "count-ev", "count-targets"];

export function generate(firstSeed: number, matches: number, worlds: number): Example[] {
  const examples: Example[] = [];
  for (let index = 0; index < matches; index++) {
    const seed = firstSeed + index;
    const players = [4, 4, 4, 3, 6][index % 5];
    const game = Game.start({ seed, players, dealer: index % players });
    const sampler = new Random(mixSeed(seed, 0x2120));
    const source = Array.from({ length: players }, () => getPolicy(SOURCE_POLICIES[sampler.int(SOURCE_POLICIES.length)]));
    const rngs = streams(mixSeed(seed, 0xbeef), players);
    const turns: Snapshot[] = [];
    const targets: Snapshot[] = [];
    let turnCount = 0;
    let targetCount = 0;
    for (let decision = game.advance(); decision; decision = game.advance()) {
      const view = game.view();
      if (decision.legal.length > 1) {
        const samples = decision.kind === "turn" ? turns : targets;
        const seen = decision.kind === "turn" ? ++turnCount : ++targetCount;
        const limit = decision.kind === "turn" ? 5 : 4;
        const slot = seen <= limit ? seen - 1 : sampler.int(seen);
        if (slot < limit) samples[slot] = { game: game.fork(mixSeed(seed, seen, limit)), view };
      }
      game.act(source[decision.seat](view, rngs[decision.seat]));
    }

    for (const [exampleIndex, snapshot] of [...turns, ...targets].entries()) {
      const { view, game } = snapshot;
      const { legal, seat, kind } = view.decision;
      const rows = legal.map(action => ({ input: features(view, action), round: 0, match: 0 }));
      for (let world = 0; world < worlds; world++) {
        const worldSeed = mixSeed(seed, exampleIndex, world, 0xa125);
        const continuationRng = new Random(mixSeed(worldSeed, 0x4519));
        const table = Array.from({ length: players }, () => (
          getPolicy(CONTINUATIONS[continuationRng.int(CONTINUATIONS.length)])
        ));
        for (const [i, action] of legal.entries()) {
          const continuation = game.fork(worldSeed);
          continuation.act(action);
          const result = match(continuation, table, mixSeed(worldSeed, 0xc0de));
          rows[i].round += result.rounds[view.round].points[seat] / worlds;
          rows[i].match += Number(result.winner === seat) / worlds;
        }
      }
      examples.push({ seed, kind, rows });
    }
  }
  return examples;
}
