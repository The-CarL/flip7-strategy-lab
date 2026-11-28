import { roundScore } from "../src/game.ts";
import { tabletopShouldStay } from "../src/strategies.ts";
import type { TabletopStrategy } from "../src/strategies.ts";

export const decisions = ["turn", "flip-three", "freeze", "second-chance"] as const;
export type CoachDecision = typeof decisions[number];
export type CoachPosition = {
  numbers: number[];
  additions: number[];
  doubled: boolean;
  shield: boolean;
  strategy: TabletopStrategy;
  decision: CoachDecision;
  alone: boolean;
  behindBanked: boolean;
};
type Advice = { action: string; reason: string };

export function advise(position: CoachPosition): Advice & { points: number } {
  const { numbers, additions, doubled, shield, strategy, decision, alone, behindBanked } = position;
  const numberCount = numbers.length;
  const highCount = numbers.filter(n => n >= 8).length;
  const subtotal = numbers.reduce((sum, value) => sum + value, 0);
  const modifiers = additions.reduce((sum, value) => sum + value, 0);
  const points = roundScore({ status: "active", numberPoints: subtotal, plus: modifiers, doubled }) + (numberCount === 7 ? 15 : 0);
  const stay = tabletopShouldStay(strategy, { points, numberCount, highCount, shield });

  function advice(action: string, reason: string) {
    return { action, reason, points };
  }

  if (numberCount === 7) return advice("Score the round", "Seven distinct numbers end the round and add 15 points.");
  if (decision === "flip-three") {
    if (alone) return advice("Take it yourself", "You are the last active player, so you must take the three cards.");
    if (behindBanked) return advice("Consider taking it", "Extra draws helped in both studies when a banked total of 200 or more would beat you.");
    return advice("Pass to an opponent", numberCount >= 4 && numberCount <= 5 && !shield
      ? "Four or five numbers without Second Chance was the riskiest common case for taking the three cards."
      : "Prefer an opponent with several high numbers and no Second Chance. Avoid giving an easy shot at seven when you have a safer target.");
  }

  if (decision === "freeze") {
    if (alone) return advice("Freeze yourself", "You are the last active player. Bank your current points.");
    if (stay) return advice("Freeze yourself", "Your selected rule says to bank your current points.");
    return advice("Freeze an opponent", "Pick the active opponent closest to seven numbers.");
  }

  if (decision === "second-chance") return advice("Give the spare away", "Choose the eligible active player with the lowest match score. Discard it if nobody can take it.");
  if (strategy === "bank-four") return advice(stay ? "Stay" : "Hit",
    stay ? "You have at least four number cards." : "Keep hitting until you have four number cards.");
  if (strategy === "bank-30") return advice(stay ? "Stay" : "Hit",
    stay ? "You have at least 30 round points, including modifiers." : "Your round score is under 30 points.");
  if (shield) return advice("Hit", "Your Second Chance covers the next duplicate.");
  if (numberCount >= 5) return advice("Stay", "You have at least five number cards without Second Chance.");
  if (stay) return advice("Stay", "You have three or more numbers and at least two are 8 or higher.");
  return advice("Hit", "You are under five numbers, and the early-stop rule has not kicked in.");
}
