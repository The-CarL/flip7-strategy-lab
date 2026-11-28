import {
  CARD_COUNTS, DOUBLE, LAST_NUMBER, PLUSES, SECOND_CHANCE,
} from "./cards.ts";
import type { Random } from "./cards.ts";
import { HIT, roundScore, STAY, WIN_SCORE } from "./game.ts";
import type { PublicSeat, View } from "./game.ts";

export type Policy = (view: View, random: Random) => number;
export const TABLETOP = ["bank-four", "bank-30", "watch-high"] as const;

export type TabletopStrategy = typeof TABLETOP[number];
type TabletopHand = Pick<PublicSeat, "numberCount" | "highCount" | "shield"> & { points: number };

export function tabletopShouldStay(strategy: TabletopStrategy, hand: TabletopHand): boolean {
  if (strategy === "bank-four") return hand.numberCount >= 4;
  if (strategy === "bank-30") return hand.points >= 30;
  return !hand.shield && (hand.numberCount >= 5 || (hand.numberCount >= 3 && hand.highCount >= 2));
}

type StoppingRule = (view: View) => number;

function actor(view: View): PublicSeat {
  return view.seats[view.decision.seat];
}

function bestTarget(view: View, score: (seat: PublicSeat, index: number) => number): number {
  let best = -Infinity;
  let choice = view.decision.legal[0];
  for (let step = 1; step <= view.seats.length; step++) {
    const i = (view.decision.seat + step) % view.seats.length;
    if (!view.decision.legal.includes(i)) continue;
    const value = score(view.seats[i], i);
    if (value > best) {
      best = value;
      choice = i;
    }
  }
  return choice;
}

export function sharedTarget(view: View, shouldStay: boolean): number {
  const { seat, kind, legal } = view.decision;
  if (legal.length === 1) return legal[0];
  if (kind === "freeze") {
    if (shouldStay) return seat;
    return bestTarget(view, (other, i) => i === seat ? -100 : other.numberCount);
  }
  if (kind === "flip-three") {
    return bestTarget(view, (other, i) => {
      if (i === seat) return -100;
      const protectedOrClose = other.shield || other.numberCount === 6;
      return other.highCount - (protectedOrClose ? 10 : 0);
    });
  }
  return bestTarget(view, other => -other.total);
}

function withTargets(turn: StoppingRule): Policy {
  return view => {
    const choice = turn(view);
    return view.decision.kind === "turn" ? choice : sharedTarget(view, choice === STAY);
  };
}

export function referenceCounts(seat: PublicSeat): number[] {
  const counts = [...CARD_COUNTS];
  for (const card of seat.cards) counts[card]--;
  if (seat.shield) counts[SECOND_CHANCE]--;
  return counts;
}

export function duplicateRisk(seat: PublicSeat, counts: readonly number[]): number {
  let duplicates = 0;
  let total = 0;
  for (let card = 0; card < counts.length; card++) {
    total += counts[card];
    if (card <= LAST_NUMBER && (seat.numberMask & (1 << card))) duplicates += counts[card];
  }
  return total ? duplicates / total : 0;
}

// Value of keeping the next card and then banking. Action cards are valued
// at the current bank amount, including when an action would force more draws.
export function hitValue(seat: PublicSeat, counts: readonly number[]): number {
  const bank = roundScore(seat);
  const multiplier = seat.doubled ? 2 : 1;
  let sum = 0;
  let total = 0;
  for (let card = 0; card < counts.length; card++) {
    if (!counts[card]) continue;
    let value = bank;
    if (card <= LAST_NUMBER) {
      if (seat.numberMask & (1 << card)) {
        value = seat.shield ? bank : 0;
      } else {
        value += card * multiplier + (seat.numberCount === 6 ? 15 : 0);
      }
    } else if (card < DOUBLE) {
      value += PLUSES[card - LAST_NUMBER - 1];
    } else if (card === DOUBLE) {
      value += seat.numberPoints;
    }
    sum += counts[card] * value;
    total += counts[card];
  }
  return total ? sum / total : bank;
}

function valueTurn(view: View, count: boolean): number {
  const own = actor(view);
  const counts = count ? view.remaining : referenceCounts(own);
  return hitValue(own, counts) > roundScore(own) ? HIT : STAY;
}

function countTarget(view: View): number {
  const { seat, kind, legal } = view.decision;
  if (legal.length === 1) return legal[0];
  const own = actor(view);
  const bank = roundScore(own);
  if (kind === "freeze") {
    const projects = view.seats.map(other => other.total + roundScore(other));
    const leadsAtFinish = own.total + bank >= WIN_SCORE &&
      projects.every((total, i) => i === seat || total < own.total + bank);
    if (leadsAtFinish || (valueTurn(view, true) === STAY && bank > 0)) return seat;
    return bestTarget(view, (other, i) => (
      i === seat ? -Infinity : 5 * other.numberCount + (other.total + roundScore(other)) / 20
    ));
  }
  if (kind === "flip-three") {
    return bestTarget(view, (other, i) => {
      const risk = duplicateRisk(other, view.remaining);
      const bust = other.shield ? 3 * risk ** 2 * (1 - risk) + risk ** 3 : 1 - (1 - risk) ** 3;
      if (i === seat) return 0.35 - bust + (other.numberCount === 6 ? 0.4 : 0);
      const flipThreat = Math.max(0, other.numberCount - 3) / 3 * (1 - bust);
      return bust * (1 + roundScore(other) / 35 + other.total / 200) - flipThreat;
    });
  }
  return sharedTarget(view, false);
}

export const BASE_POLICIES: Readonly<Record<string, Policy>> = {
  random: (view, random) => view.decision.legal[random.int(view.decision.legal.length)],
  "always-stay": withTargets(() => STAY),
  "always-hit": withTargets(() => HIT),
  ...Object.fromEntries(TABLETOP.map(strategy => [strategy, withTargets(view => {
    const own = actor(view);
    const { numberCount, highCount, shield } = own;
    return tabletopShouldStay(strategy, { numberCount, highCount, shield, points: roundScore(own) }) ? STAY : HIT;
  })])),
  "frequency-ev": withTargets(view => valueTurn(view, false)),
  "count-ev": withTargets(view => valueTurn(view, true)),
  "count-targets": view => view.decision.kind === "turn" ? valueTurn(view, true) : countTarget(view),
};
