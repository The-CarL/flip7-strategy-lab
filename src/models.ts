import { FREEZE } from "./cards.ts";
import { readFileSync } from "node:fs";
import { HIT, roundScore, STAY } from "./game.ts";
import type { View } from "./game.ts";
import { duplicateRisk, hitValue, referenceCounts, sharedTarget } from "./strategies.ts";
import type { Policy } from "./strategies.ts";

export const FEATURES = [
  "hit", "stay", "freeze", "flip_three", "second_chance", "self",
  "my_count", "my_high", "my_bank", "my_total", "my_shield", "my_doubled",
  "my_duplicate_risk", "my_hit_edge", "max_other_total", "max_other_projected",
  "max_other_active_count", "active_opponents", "player_count", "relative_dealer",
  "target_count", "target_high", "target_bank", "target_total", "target_shield",
  "target_duplicate_risk", "target_already_assigned", "target_already_frozen",
] as const;

export function features(view: View, action: number): number[] {
  const { kind, seat } = view.decision;
  const self = view.seats[seat];
  const targetIndex = kind === "turn" ? seat : action;
  const target = view.seats[targetIndex];
  const selfCounts = referenceCounts(self);
  const targetCounts = target === self ? selfCounts : referenceCounts(target);
  let maxTotal = 0;
  let maxProjected = 0;
  let maxActiveCount = 0;
  let activeOpponents = 0;
  for (const [i, other] of view.seats.entries()) {
    if (i === seat) continue;
    maxTotal = Math.max(maxTotal, other.total);
    maxProjected = Math.max(maxProjected, other.total + roundScore(other));
    if (other.status === "active") {
      maxActiveCount = Math.max(maxActiveCount, other.numberCount);
      activeOpponents++;
    }
  }
  return [
    Number(kind === "turn" && action === HIT), Number(kind === "turn" && action === STAY),
    Number(kind === "freeze"), Number(kind === "flip-three"), Number(kind === "second-chance"),
    Number(targetIndex === seat),
    self.numberCount, self.highCount, roundScore(self), self.total, Number(self.shield),
    Number(self.doubled), duplicateRisk(self, selfCounts),
    hitValue(self, selfCounts) - roundScore(self), maxTotal, maxProjected,
    maxActiveCount, activeOpponents, view.seats.length,
    (seat - view.dealer + view.seats.length) % view.seats.length,
    target.numberCount, target.highCount, roundScore(target), target.total, Number(target.shield),
    duplicateRisk(target, targetCounts),
    view.alreadyAssigned.filter(assignment => assignment.target === targetIndex).length,
    Number(view.alreadyAssigned.some(assignment => assignment.target === targetIndex && assignment.card === FREEZE)),
  ];
}

type Tree = {
  type: "tree";
  left: number[]; right: number[]; feature: number[]; threshold: number[]; value: number[];
};
type Mlp = {
  type: "mlp"; mean: number[]; scale: number[];
  weights: number[][][]; biases: number[][];
};
type Model = Tree | Mlp;
type Artifact = {
  features: string[];
  models: Record<string, Model>;
};

export function predict(model: Model, input: number[]): number {
  if (model.type === "tree") {
    let node = 0;
    while (model.left[node] !== -1) {
      const feature = Math.fround(input[model.feature[node]]);
      node = feature <= model.threshold[node] ? model.left[node] : model.right[node];
    }
    return model.value[node];
  }

  let current = input.map((value, i) => (value - model.mean[i]) / model.scale[i]);
  for (const [layer, weights] of model.weights.entries()) {
    const last = layer === model.weights.length - 1;
    const output = [...model.biases[layer]];
    for (let i = 0; i < current.length; i++) {
      for (let j = 0; j < output.length; j++) output[j] += current[i] * weights[i][j];
    }
    current = last ? output : output.map(value => Math.max(0, value));
  }
  return current[0];
}

export function loadModels(path: string): Artifact {
  const artifact: Artifact = JSON.parse(readFileSync(path, "utf8"));
  if (JSON.stringify(artifact.features) !== JSON.stringify(FEATURES)) {
    throw new Error("The model artifact uses an incompatible feature schema.");
  }
  return artifact;
}

export function learnedPolicy(model: Model, useTargets: boolean): Policy {
  return view => {
    const pick = (observation: View): number => {
      let result = observation.decision.legal[0];
      let score = -Infinity;
      for (const action of observation.decision.legal) {
        const value = predict(model, features(observation, action));
        if (value > score || (value === score && observation.decision.kind === "turn" && action === STAY)) {
          score = value;
          result = action;
        }
      }
      return result;
    };
    const { decision } = view;
    if (decision.legal.length === 1) return decision.legal[0];
    if (decision.kind === "turn" || useTargets) return pick(view);
    const turn = { ...view, decision: { kind: "turn" as const, seat: decision.seat, legal: [HIT, STAY] } };
    const player = view.seats[decision.seat];
    return sharedTarget(view, (player.cards.length > 0 || player.shield) && pick(turn) === STAY);
  };
}
