import assert from "node:assert/strict";
import test from "node:test";
import { advise } from "../web/coach-advice.ts";
import type { CoachPosition } from "../web/coach-advice.ts";

const position: CoachPosition = {
  numbers: [3, 8, 11], additions: [], doubled: false, shield: false,
  strategy: "watch-high", decision: "turn", alone: false, behindBanked: false,
};

test("the tabletop coach uses the same stopping rules as the lab", () => {
  assert.equal(advise(position).action, "Stay");
  assert.equal(advise({ ...position, shield: true }).action, "Hit");
  assert.equal(advise({ ...position, strategy: "bank-four" }).action, "Hit");
  assert.equal(advise({ ...position, strategy: "bank-30", additions: [8] }).action, "Stay");
});

test("the tabletop coach doubles numbers before adding modifiers and the bonus", () => {
  const advice = advise({ ...position, numbers: [0, 1, 2, 3, 4, 5, 6], additions: [4], doubled: true });
  assert.equal(advice.points, 61);
  assert.equal(advice.action, "Score the round");
});

test("the Flip Three coach distinguishes an optional chase and a mandatory self-target", () => {
  const forced = { ...position, decision: "flip-three" as const };
  assert.equal(advise(forced).action, "Pass to an opponent");
  assert.equal(advise({ ...forced, behindBanked: true }).action, "Consider taking it");
  assert.equal(advise({ ...forced, alone: true, behindBanked: true }).action, "Take it yourself");
});
