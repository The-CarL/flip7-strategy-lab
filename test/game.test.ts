import assert from "node:assert/strict";
import test from "node:test";
import { CARD_COUNTS, DOUBLE, FLIP_THREE, FREEZE, Random, SECOND_CHANCE } from "../src/cards.ts";
import { getPolicy } from "../src/experiments.ts";
import { Game, HIT, STAY } from "../src/game.ts";
import type { DecisionKind, Event } from "../src/game.ts";

function rig(prefix: number[]) {
  const trace: Event[] = [];
  const game = Game.start({ players: 3, seed: 42, drawPrefix: prefix, trace: event => trace.push(event) });
  return { game, trace };
}

function choose(game: Game, kind: DecisionKind, seat: number, action: number): void {
  const decision = game.advance();
  assert.equal(decision?.kind, kind);
  assert.equal(decision?.seat, seat);
  game.act(action);
}

test("a player frozen before their opening card is skipped", () => {
  const { game, trace } = rig([FREEZE, 5, 7, 3]);
  choose(game, "freeze", 1, 2);
  assert.equal(game.advance()?.seat, 0);
  assert.equal(game.view().seats[2].status, "frozen");
  assert.deepEqual(trace.filter(event => event.event === "draw").map(event => event.seat), [1, 0, 1]);
  assert.deepEqual(game.inventory(), CARD_COUNTS);
});

test("opening Flip Three resolves immediately and Second Chance can save its next draw", () => {
  const { game, trace } = rig([FLIP_THREE, 9, SECOND_CHANCE, 9, 6, 7]);
  choose(game, "flip-three", 1, 2);
  assert.equal(game.advance()?.seat, 2);
  const { seats, remaining } = game.view();
  assert.equal(seats[2].shield, false);
  assert.deepEqual(seats[2].cards, [9]);
  assert.equal(remaining[9], 7);
  assert.equal(remaining[SECOND_CHANCE], 2);
  assert.equal(trace.filter(event => event.event === "saved").length, 1);
  choose(game, "turn", 2, STAY);
  assert.equal(game.advance()?.seat, 0);
  assert.deepEqual(game.inventory(), CARD_COUNTS);
});

test("a saved duplicate on an ordinary hit consumes the turn", () => {
  const { game } = rig([SECOND_CHANCE, 5, 6, 8, 7, 10, 8, 11]);
  choose(game, "turn", 1, HIT);
  choose(game, "turn", 2, HIT);
  choose(game, "turn", 0, HIT);
  choose(game, "turn", 1, HIT);
  assert.equal(game.advance()?.seat, 2);
  assert.equal(game.view().seats[1].shield, false);
  assert.deepEqual(game.view().seats[1].cards, [8]);
});

test("batch assignments precede resolution; Freeze can cancel a queued Flip Three", () => {
  const { game, trace } = rig([FLIP_THREE, FREEZE, FLIP_THREE, 4, 5, 6]);
  choose(game, "flip-three", 1, 1);
  choose(game, "freeze", 1, 2);
  assert.equal(game.advance()?.kind, "flip-three");
  assert.deepEqual(game.view().alreadyAssigned, [{ card: FREEZE, target: 2 }]);
  choose(game, "flip-three", 1, 2);
  assert.equal(game.advance()?.seat, 1);
  assert.equal(game.view().seats[2].status, "frozen");
  assert.equal(trace.filter(event => event.event === "draw" && event.forced).length, 3);
  assert.deepEqual(game.inventory(), CARD_COUNTS);
});

test("an earlier Freeze takes effect before an action assigned in a nested sequence", () => {
  const { game, trace } = rig([FLIP_THREE, FLIP_THREE, FREEZE, 4, FLIP_THREE, 5, 6, 7]);
  choose(game, "flip-three", 1, 1);
  choose(game, "flip-three", 1, 2);
  choose(game, "freeze", 1, 0);
  const nested = game.advance();
  assert.equal(nested?.kind, "flip-three");
  assert.equal(nested?.seat, 2);
  assert.deepEqual(game.view().alreadyAssigned, [{ card: FREEZE, target: 0 }]);
  assert.deepEqual(game.inventory(), CARD_COUNTS);
  game.act(0);
  assert.equal(game.advance()?.seat, 2);
  assert.equal(game.view().seats[0].status, "frozen");
  assert.equal(trace.filter(event => event.event === "flip-three").length, 2);
  assert.deepEqual(game.inventory(), CARD_COUNTS);
});

test("a later bust drops delayed actions and stops a forced sequence", () => {
  const { game, trace } = rig([FLIP_THREE, 8, FREEZE, 8, 5, 6, 7]);
  choose(game, "flip-three", 1, 1);
  assert.equal(game.advance()?.kind, "turn");
  assert.equal(game.view().seats[1].status, "busted");
  assert.equal(trace.filter(event => event.event === "assign").length, 1);
  assert.deepEqual(game.inventory(), CARD_COUNTS);
});

test("an extra Second Chance is assigned immediately, even before a later bust", () => {
  const { game } = rig([SECOND_CHANCE, 5, 6, 8, FLIP_THREE, SECOND_CHANCE, 8, 8, 7]);
  choose(game, "turn", 1, HIT);
  choose(game, "turn", 2, HIT);
  choose(game, "flip-three", 2, 1);
  choose(game, "second-chance", 1, 0);
  assert.equal(game.advance()?.seat, 0);
  assert.equal(game.view().seats[0].shield, true);
  assert.equal(game.view().seats[1].status, "busted");
  assert.deepEqual(game.inventory(), CARD_COUNTS);
});

test("Flip 7 stops a forced sequence and adds its bonus after modifiers", () => {
  const { game, trace } = rig([0, 8, 9, 1, 2, 3, 4, 5, DOUBLE, 17, FLIP_THREE, 6, 7]);
  choose(game, "turn", 1, HIT);
  choose(game, "turn", 2, STAY);
  choose(game, "turn", 0, STAY);
  for (let i = 0; i < 7; i++) choose(game, "turn", 1, HIT);
  choose(game, "flip-three", 1, 1);
  game.advance();
  const scoring = trace.find(event => event.event === "round-end");
  assert.deepEqual(scoring?.points, [9, 67, 8]);
  assert.equal(scoring?.flip, 1);
  const nextDraw = trace[trace.indexOf(scoring!) + 2];
  assert.equal(nextDraw.card, "7");
  assert.equal(nextDraw.seat, 2);
  assert.equal(nextDraw.forced, false);
  assert.deepEqual(game.inventory(), CARD_COUNTS);
});

test("rounds continue through a tie at 200 until a single player leads", () => {
  const trace: Event[] = [];
  const game = Game.start({ players: 3, seed: 437, trace: event => trace.push(event) });
  const rng = new Random(437);
  const policy = getPolicy("bank-four");
  for (let decision = game.advance(); decision; decision = game.advance()) {
    game.act(policy(game.view(), rng));
  }
  const rounds = trace.filter(event => event.event === "round-end");
  assert.deepEqual(rounds.at(-2)?.totals, [220, 172, 220]);
  for (const event of rounds.slice(0, -1)) {
    const totals = event.totals as number[];
    const high = Math.max(...totals);
    assert.ok(high < 200 || totals.filter(total => total === high).length > 1);
  }
  const { totals, winner } = game.result();
  assert.ok(totals[winner] >= 200);
  assert.equal(totals.filter(total => total >= totals[winner]).length, 1);
});

test("seeded matches are replayable and every card stays accounted for", () => {
  for (const players of [3, 4, 6, 18]) {
    let reshuffles = 0;
    function run(seed: number) {
      const game = Game.start({
        players, seed, trace: event => { reshuffles += Number(event.event === "reshuffle"); },
      });
      const rng = new Random(seed);
      const policy = getPolicy("random");
      for (let decision = game.advance(); decision; decision = game.advance()) {
        assert.deepEqual(game.inventory(), CARD_COUNTS);
        game.act(policy(game.view(), rng));
      }
      assert.deepEqual(game.inventory(), CARD_COUNTS);
      return game.result();
    }
    for (let seed = 200; seed < 209; seed++) assert.deepEqual(run(seed), run(seed));
    assert.ok(reshuffles > 0, `expected a reshuffle with ${players} players`);
  }
});
