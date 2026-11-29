import type { Panel } from "../src/experiments.ts";
import type { Event, Result } from "../src/game.ts";

export const strategies = {
  "bank-four": "Bank at Four",
  "bank-30": "Bank at 30",
  "watch-high": "Watch the High Cards",
  "frequency-ev": "Baseline probabilities",
  "count-ev": "Card counter",
  "count-targets": "Counter with targeting",
  "tree-round": "Decision tree · round",
  "tree-match": "Decision tree · match",
  "tree-round-targets": "Decision tree · round + targets",
  "tree-match-targets": "Decision tree · match + targets",
  "mlp-round": "Neural net · round",
  "mlp-match": "Neural net · match",
  "mlp-round-targets": "Neural net · round + targets",
  "mlp-match-targets": "Neural net · match + targets",
  random: "Random",
  "always-hit": "Always Hit",
  "always-stay": "Always Stay",
} as const;

export const preferences = {
  "": "Strategy default",
  "-flip-self": "Always take",
  "-flip-other": "Always pass",
  "-flip-rule": "Hand-size rule",
  "-flip-risk": "Counted risk",
} as const;

export const lineups = {
  tabletop: ["bank-four", "bank-30", "watch-high", "bank-four", "bank-30"],
  mixed: ["bank-four", "bank-30", "watch-high", "frequency-ev", "count-ev"],
  learned: ["watch-high", "count-targets", "mlp-round", "tree-round", "count-ev"],
} as const;

export type Interval = { mean: number; lower: number; upper: number };
export type LeagueRow = { name: string; win: Interval; bustRate: number; flipRate: number };
export type LeagueResult = {
  games: number; dealBlocks: number; rows: LeagueRow[];
  differences: { winDifference: Interval }[];
};
export type CaseRow = {
  label: string; decisions: number; selfWin: number; opponentWin: number; winDifference: Interval;
};
export type Published = {
  benchmark: { games: number; rows: LeagueRow[] };
  cases: { label: string; rows: Record<string, CaseRow> }[];
};
export type Trial = {
  players: number; seed: number; blocks: number; names: string[]; opponents: string[];
};
export type Replay = { seed: number; names: string[]; events: Event[]; result: Result };

export type Request = { kind: "run"; trial: Trial } |
  { kind: "replay"; seed: number; names: string[] };
export type Reply = { kind: "progress"; blocks: number; result: LeagueResult } |
  { kind: "replay"; replay: Replay } | { kind: "error"; message: string };

export function nameOf(id: string): string {
  const base = id.replace(/-flip-(self|other|rule|risk)$/, "") as keyof typeof strategies;
  const suffix = id.slice(base.length) as keyof typeof preferences;
  return strategies[base] + (suffix ? ` · ${preferences[suffix]}` : "");
}

export function panelFor(trial: Trial, offset: number, blocks: number): Panel {
  return {
    name: "Browser tournament", players: trial.players, seed: trial.seed + offset,
    blocksPerLineup: blocks, opponents: [trial.opponents],
  };
}
