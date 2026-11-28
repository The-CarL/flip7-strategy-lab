import assert from "node:assert/strict";
import test from "node:test";
import { CARD_COUNTS, FLIP_THREE, FREEZE, LAST_NUMBER, Random } from "../src/cards.ts";
import { getPolicy } from "../src/experiments.ts";
import { FLIP_PREFERENCES, threeDrawBustRisk } from "../src/flip-three.ts";
import { Game, HIT } from "../src/game.ts";
import { loadModels } from "../src/model-file.ts";
import type { DecisionKind, View } from "../src/game.ts";

function openingFlip(): View {
  const game = Game.start({ players: 4, seed: 42, drawPrefix: [FLIP_THREE] });
  assert.equal(game.advance()?.kind, "flip-three");
  return game.view();
}

test("each Flip Three preference applies to hand-written and learned policies", () => {
  const artifact = loadModels(new URL("../models/trained.json", import.meta.url).pathname);
  const view = openingFlip();
  const seat = view.decision.seat;
  for (const base of ["random", "watch-high", "count-targets", "tree-round-targets", "mlp-match-targets"]) {
    const act = (suffix: string, state: View = view) => getPolicy(`${base}-flip-${suffix}`, artifact)(state, new Random(12));
    assert.equal(act("self"), seat);
    assert.notEqual(act("other"), seat);
    assert.equal(act("rule"), seat);
    assert.ok(view.decision.legal.includes(act("risk")));
    const forced = { ...view, decision: { ...view.decision, legal: [seat] } };
    for (const suffix of FLIP_PREFERENCES) assert.equal(act(suffix, forced), seat);
  }
});

test("variants preserve the underlying policy for Hit, Stay and other actions", () => {
  const view = openingFlip();
  const base = getPolicy("random");
  for (const kind of ["turn", "freeze", "second-chance"] as DecisionKind[]) {
    const regular = { ...view, decision: { ...view.decision, kind } };
    const expected = base(regular, new Random(12));
    for (const preference of FLIP_PREFERENCES) {
      assert.equal(getPolicy(`random-flip-${preference}`)(regular, new Random(12)), expected);
    }
  }
});

test("the tabletop rule passes on a lone high number without protection", () => {
  const game = Game.start({ players: 3, seed: 42, drawPrefix: [12, 3, 5, FLIP_THREE] });
  assert.equal(game.advance()?.kind, "turn");
  game.act(HIT);
  assert.equal(game.advance()?.kind, "flip-three");
  const view = game.view();
  assert.notEqual(getPolicy("watch-high-flip-rule")(view, new Random(1)), view.decision.seat);
});

test("three-draw risk agrees with enumerating physical cards and one saved duplicate", () => {
  const view = openingFlip();
  const deck = [4, 4, 4, 5, 5, 6, 6, 6, 17, FREEZE];
  const counts = CARD_COUNTS.map((_, card) => deck.filter(value => value === card).length);
  for (const shield of [false, true]) {
    const hand = { ...view.seats[0], numberMask: 1 << 4, shield };
    let busts = 0;
    let trials = 0;
    for (let a = 0; a < deck.length; a++) {
      for (let b = a + 1; b < deck.length; b++) {
        for (let c = b + 1; c < deck.length; c++) {
          const numbers = [deck[a], deck[b], deck[c]].filter(card => card <= LAST_NUMBER);
          const duplicates = numbers.length + 1 - new Set([4, ...numbers]).size;
          trials++;
          busts += Number(duplicates > Number(shield));
        }
      }
    }
    assert.ok(Math.abs(threeDrawBustRisk(hand, counts) - busts / trials) < 1e-12);
  }
});
