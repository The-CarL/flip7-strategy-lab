import { LAST_NUMBER } from "./cards.ts";
import { roundScore, WIN_SCORE } from "./game.ts";
import type { PublicSeat, View } from "./game.ts";
import type { Policy } from "./strategies.ts";

export const FLIP_PREFERENCES = ["self", "other", "rule", "risk"] as const;
export type FlipPreference = typeof FLIP_PREFERENCES[number];

export function opponentFlipView(view: View): View {
  const { decision } = view;
  const opponents = decision.legal.filter(seat => seat !== decision.seat);
  if (!opponents.length) return view;
  return { ...view, decision: { ...decision, legal: opponents } };
}

export function withFlipPreference(policy: Policy, preference: FlipPreference): Policy {
  return (view, random) => {
    const { decision } = view;
    if (decision.kind !== "flip-three" || decision.legal.length < 2 || !decision.legal.includes(decision.seat)) {
      return policy(view, random);
    }

    const own = view.seats[decision.seat];
    let self = preference === "self";
    if (preference === "rule") self = tabletopFlip(own);
    if (preference === "risk") self = countedFlip(view);

    if (!self) return policy(opponentFlipView(view), random);
    return policy({ ...view, decision: { ...decision, legal: [decision.seat] } }, random);
  };
}

function tabletopFlip(seat: PublicSeat): boolean {
  return (seat.numberCount <= 1 && seat.highCount === 0) ||
    (seat.shield && (seat.numberCount <= 3 || seat.numberCount === 6));
}

function choose2(n: number): number {
  return n * (n - 1) / 2;
}

function choose3(n: number): number {
  return n * (n - 1) * (n - 2) / 6;
}

// Count combinations of three cards with zero repeated numbers, plus
// combinations with one repeat if a Second Chance is already in hand.
// Newly drawn actions and an early Flip 7 are outside this estimate.
export function threeDrawBustRisk(seat: PublicSeat, counts: readonly number[]): number {
  let special = 0;
  let seen = 0;
  let unique = 0;
  let uniquePairs = 0;
  let uniqueTriples = 0;
  let newDouble = 0;
  let newDoubleWithSame = 0;

  for (const [card, copies] of counts.entries()) {
    if (card > LAST_NUMBER) {
      special += copies;
    } else if (seat.numberMask & (1 << card)) {
      seen += copies;
    } else {
      uniqueTriples += uniquePairs * copies;
      uniquePairs += unique * copies;
      unique += copies;
      newDouble += choose2(copies);
      newDoubleWithSame += choose2(copies) * copies;
    }
  }

  const total = choose3(special + seen + unique);
  if (total <= 0) return NaN;
  let safe = choose3(special) + unique * choose2(special) + uniquePairs * special + uniqueTriples;
  if (seat.shield) {
    safe += seen * (choose2(special) + unique * special + uniquePairs);
    safe += newDouble * (unique + special) - newDoubleWithSame;
  }
  return 1 - safe / total;
}

function countedFlip(view: View): boolean {
  const { decision, seats, remaining } = view;
  const own = seats[decision.seat];
  const risk = threeDrawBustRisk(own, remaining);
  if (Number.isNaN(risk)) return tabletopFlip(own);
  const projected = own.total + roundScore(own);

  const likelyTarget = decision.legal.some(index => {
    const other = seats[index];
    return index !== decision.seat && other.numberCount !== 6 &&
      other.total + roundScore(other) >= projected + 10 && threeDrawBustRisk(other, remaining) >= 0.65;
  });
  if (likelyTarget) return false;

  const bankedLeader = Math.max(
    0, ...seats.filter((other, index) => index !== decision.seat && other.status !== "active")
      .map(other => other.total + roundScore(other)),
  );
  const chasing = bankedLeader >= WIN_SCORE && projected <= bankedLeader;
  return (own.numberCount === 6 && own.shield) ||
    (risk <= (chasing ? 0.45 : 0.2) && (own.numberCount <= 3 || own.numberCount === 6 || chasing));
}
