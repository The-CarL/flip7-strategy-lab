import { mixSeed, Random } from "./cards.ts";
import { getPolicy, match } from "./experiments.ts";
import { opponentFlipView, threeDrawBustRisk } from "./flip-three.ts";
import { Game, roundScore, WIN_SCORE } from "./game.ts";
import type { View } from "./game.ts";
import type { parseModels } from "./models.ts";

type Models = ReturnType<typeof parseModels>;
type Snapshot = { game: Game; view: View };
export type CasePanel = { seed: number; matches: number; worlds: number; tables: string[][] };
type Score = { win: number; points: number; bust: number; flip: number };
const CONTEXTS = [
  "Opponent target has six numbers",
  "Only opponent has six numbers",
  "Own line empty, opponent target has 0–1 numbers",
  "Low own risk, little to take from opponent",
  "Behind a banked score of at least 200",
] as const;
type Context = typeof CONTEXTS[number];
export type FlipCase = {
  seed: number; table: number; band: string; shield: boolean;
  self: Score; opponent: Score; contexts: Context[];
};

function band(view: View): string {
  const own = view.seats[view.decision.seat];
  const count = own.numberCount;
  if (count <= 1) return own.highCount ? "1 high (8–12)" : "0–1 low (0–7)";
  if (count <= 3) return "2–3";
  if (count <= 5) return "4–5";
  return "6";
}

function contexts(view: View, opponentIndex: number): Context[] {
  const { decision, seats, remaining } = view;
  const own = seats[decision.seat];
  const target = seats[opponentIndex];
  const result: Context[] = [];
  if (target.numberCount === 6) {
    result.push(CONTEXTS[0]);
    if (decision.legal.length === 2) result.push(CONTEXTS[1]);
  }
  if (own.numberCount === 0 && target.numberCount <= 1) result.push(CONTEXTS[2]);
  if (threeDrawBustRisk(own, remaining) <= 0.2 &&
      (target.shield || (target.numberCount <= 1 && roundScore(target) < 12))) result.push(CONTEXTS[3]);
  if (seats.some((seat, index) => index !== decision.seat && seat.status !== "active" &&
      seat.total + roundScore(seat) >= WIN_SCORE &&
      seat.total + roundScore(seat) > own.total + roundScore(own))) result.push(CONTEXTS[4]);
  return result;
}

function emptyScore(): Score {
  return { win: 0, points: 0, bust: 0, flip: 0 };
}

export function flipCases(panel: CasePanel, models: Models): FlipCase[] {
  if (!Number.isSafeInteger(panel.matches) || panel.matches < 1 ||
      !Number.isSafeInteger(panel.worlds) || panel.worlds < 1 || !panel.tables.length ||
      panel.tables.some(table => table.length !== 4)) throw new Error("Invalid four-player case setup.");

  const tables = panel.tables.map(table => table.map(name => getPolicy(name, models)));
  const targetPolicy = getPolicy("count-targets");
  const cases: FlipCase[] = [];
  for (let i = 0; i < panel.matches; i++) {
    const seed = panel.seed + i;
    const tableIndex = i % tables.length;
    const table = tables[tableIndex];
    const source = Game.start({ players: table.length, seed, dealer: Math.floor(i / tables.length) % table.length });
    const sampler = new Random(mixSeed(seed, 0xaee7));
    const playerRandoms = table.map((_, seat) => new Random(mixSeed(seed, seat, 0x8e57)));
    const samples = new Map<string, Snapshot & { seen: number }>();

    for (let decision = source.advance(); decision; decision = source.advance()) {
      const view = source.view();
      if (decision.kind === "flip-three" && decision.legal.length > 1 && !view.alreadyAssigned.length) {
        const key = `${band(view)}:${view.seats[decision.seat].shield}`;
        const previous = samples.get(key);
        const seen = (previous?.seen ?? 0) + 1;
        if (sampler.int(seen) === 0) {
          samples.set(key, { game: source.fork(mixSeed(seed, seen)), view, seen });
        } else {
          previous!.seen = seen;
        }
      }
      source.act(table[decision.seat](view, playerRandoms[decision.seat]));
    }

    for (const [j, { game, view }] of [...samples.values()].entries()) {
      const seat = view.decision.seat;
      const chosenOpponent = targetPolicy(opponentFlipView(view), playerRandoms[seat]);
      const record: FlipCase = {
        seed, table: tableIndex, band: band(view), shield: view.seats[seat].shield,
        self: emptyScore(), opponent: emptyScore(), contexts: contexts(view, chosenOpponent),
      };
      for (let world = 0; world < panel.worlds; world++) {
        const worldSeed = mixSeed(seed, j, world, 0x73ba);
        for (const [target, score] of [[seat, record.self], [chosenOpponent, record.opponent]] as const) {
          let roundBusted = false;
          let roundOver = false;
          const branch = game.fork(worldSeed, event => {
            if (event.event === "round-end") roundOver = true;
            if (!roundOver && event.event === "bust" && event.seat === seat) roundBusted = true;
          });
          branch.act(target);
          const result = match(branch, table, mixSeed(worldSeed, 0xb0aa));
          const round = result.rounds[view.round];
          score.win += Number(result.winner === seat) / panel.worlds;
          score.points += round.points[seat] / panel.worlds;
          score.bust += Number(roundBusted) / panel.worlds;
          score.flip += Number(round.flip === seat) / panel.worlds;
        }
      }
      cases.push(record);
    }
  }
  return cases;
}

function summarizeGroup(cases: readonly FlipCase[], tables: number) {
  const n = cases.length;
  const difference = ({ self, opponent }: FlipCase) => self.win - opponent.win;
  const byTable = Array.from({ length: tables }, (_, table) => cases.filter(example => example.table === table));
  const variance = byTable.reduce((sum, table) => {
    if (!table.length) return sum;
    const mean = table.reduce((total, example) => total + difference(example), 0) / table.length;
    const clusters = new Map<number, number>();
    for (const example of table) {
      clusters.set(example.seed, (clusters.get(example.seed) ?? 0) + difference(example) - mean);
    }
    if (clusters.size < 2) return sum;
    const squares = [...clusters.values()].reduce((total, value) => total + value ** 2, 0);
    return sum + squares * clusters.size / (clusters.size - 1);
  }, 0);
  const mean = cases.reduce((sum, example) => sum + difference(example), 0) / n;
  const margin = 1.96 * Math.sqrt(variance) / n;
  return {
    decisions: n,
    sourceMatches: new Set(cases.map(example => example.seed)).size,
    winDifference: { mean, lower: mean - margin, upper: mean + margin },
    selfWin: cases.reduce((sum, x) => sum + x.self.win, 0) / n,
    opponentWin: cases.reduce((sum, x) => sum + x.opponent.win, 0) / n,
    selfBust: cases.reduce((sum, x) => sum + x.self.bust, 0) / n,
    opponentBust: cases.reduce((sum, x) => sum + x.opponent.bust, 0) / n,
    selfFlip: cases.reduce((sum, x) => sum + x.self.flip, 0) / n,
    opponentFlip: cases.reduce((sum, x) => sum + x.opponent.flip, 0) / n,
    pointDifference: cases.reduce((sum, { self, opponent }) => sum + self.points - opponent.points, 0) / n,
  };
}

export function summarizeCases(cases: readonly FlipCase[], tables: number) {
  const rows = [];
  for (const band of ["0–1 low (0–7)", "1 high (8–12)", "2–3", "4–5", "6"]) {
    for (const shield of [false, true]) {
      const subset = cases.filter(example => example.band === band && example.shield === shield);
      if (subset.length) rows.push({ band, shield, ...summarizeGroup(subset, tables) });
    }
  }
  const contextRows = CONTEXTS.flatMap(context => {
    const subset = cases.filter(example => example.contexts.includes(context));
    return subset.length ? [{ context, ...summarizeGroup(subset, tables) }] : [];
  });
  return { rows, contextRows };
}
