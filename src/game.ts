import {
  CARD_COUNTS, CARD_NAMES, DOUBLE, FLIP_THREE, FREEZE, LAST_NUMBER,
  PLUSES, Random, SECOND_CHANCE,
} from "./cards.ts";

export const HIT = 0;
export const STAY = 1;
export const WIN_SCORE = 200;

export type Status = "active" | "stayed" | "frozen" | "busted";
export type DecisionKind = "turn" | "freeze" | "flip-three" | "second-chance";
export type Decision = { kind: DecisionKind; seat: number; legal: readonly number[] };

export type Seat = {
  status: Status;
  total: number;
  cards: number[];
  numberMask: number;
  numberCount: number;
  highCount: number;
  numberPoints: number;
  plus: number;
  doubled: boolean;
  shield: boolean;
  busts: number;
  flips: number;
};

export type PublicSeat = Readonly<Omit<Seat, "cards"> & { cards: readonly number[] }>;
export type View = Readonly<{
  decision: Decision;
  seats: readonly PublicSeat[];
  round: number;
  dealer: number;
  remaining: readonly number[];
  alreadyAssigned: readonly Readonly<{ card: number; target: number }>[];
}>;

export type Round = { points: number[]; flip: number | null };
export type Result = { winner: number; totals: number[]; busts: number[]; flips: number[]; rounds: Round[] };
export type Event = Record<string, unknown> & { event: string };
type Trace = (event: Event) => void;
type Assigned = { target: number; card: number };
type Assignment = { seat: number; cards: number[]; finishFlip?: boolean };
type Force = { seat: number; left: number; delayed: number[] };
type State = {
  seats: Seat[];
  deck: number[];
  deckCounts: number[];
  discards: number[];
  discardCounts: number[];
  dealer: number;
  cursor: number;
  active: number;
  rounds: Round[];
  flip: number | null;
  exhausted: boolean;
  forced?: Force;
  assigning?: Assignment;
  scheduled: Assigned[];
  decision?: Decision;
  winner?: number;
};

function emptySeat(total = 0, busts = 0, flips = 0): Seat {
  return {
    status: "active", total, busts, flips, cards: [], numberMask: 0, numberCount: 0,
    highCount: 0, numberPoints: 0, plus: 0, doubled: false, shield: false,
  };
}

export function roundScore(seat: Pick<PublicSeat, "status" | "numberPoints" | "plus" | "doubled">): number {
  return seat.status === "busted" ? 0 : seat.numberPoints * (seat.doubled ? 2 : 1) + seat.plus;
}

export class Game {
  private state: State;
  private random: Random;
  private trace?: Trace;

  private constructor(state: State, random: Random, trace?: Trace) {
    this.state = state;
    this.random = random;
    this.trace = trace;
  }

  static start(options: {
    players: number; seed: number; dealer?: number; drawPrefix?: readonly number[]; trace?: Trace;
  }): Game {
    const { players, seed, dealer = 0, drawPrefix = [], trace } = options;
    if (!Number.isInteger(players) || players < 3 || players > 18) {
      throw new Error("The single-deck model supports 3–18 players.");
    }
    if (!Number.isInteger(dealer) || dealer < 0 || dealer >= players) throw new Error("Invalid dealer.");
    const random = new Random(seed);
    const deckCounts = [...CARD_COUNTS];
    for (const card of drawPrefix) {
      if (!Number.isInteger(card) || !(deckCounts[card] > 0)) throw new Error("Invalid draw prefix.");
      deckCounts[card]--;
    }
    const deck = deckCounts.flatMap((count, card) => Array<number>(count).fill(card));
    random.shuffle(deck);
    deck.push(...[...drawPrefix].reverse());
    const game = new Game({
      seats: Array.from({ length: players }, () => emptySeat()), deck,
      deckCounts: [...CARD_COUNTS], discards: [], discardCounts: CARD_COUNTS.map(() => 0),
      dealer, cursor: (dealer + 1) % players, active: players, rounds: [],
      flip: null, exhausted: false, scheduled: [],
    }, random, trace);
    trace?.({ event: "round-start", round: 1, dealer });
    return game;
  }

  get round(): number {
    return this.state.rounds.length;
  }

  // The current deck composition is determined by the public deal and discard history.
  // Reshuffle its ordering and use an independent stream for all later reshuffles.
  fork(seed: number, trace?: Trace): Game {
    const state = structuredClone(this.state);
    const random = new Random(seed);
    state.deck = state.deckCounts.flatMap((count, card) => Array<number>(count).fill(card));
    random.shuffle(state.deck);
    return new Game(state, random, trace);
  }

  view(): View {
    const state = this.state;
    if (!state.decision) throw new Error("No decision is pending.");
    return {
      decision: { ...state.decision, legal: [...state.decision.legal] },
      seats: state.seats.map(seat => ({ ...seat, cards: [...seat.cards] })),
      round: this.round,
      dealer: state.dealer,
      remaining: [...(state.deck.length ? state.deckCounts : state.discardCounts)],
      alreadyAssigned: state.scheduled.map(action => ({ ...action })),
    };
  }

  advance(): Decision | undefined {
    const state = this.state;
    while (state.winner === undefined && !state.decision) {
      if (state.flip !== null || state.exhausted || !state.active) {
        this.finishRound();
        continue;
      }

      if (state.assigning) {
        const { seat, cards } = state.assigning;
        if (cards.length) {
          const card = cards[0];
          const legal = state.seats.flatMap((player, target) => {
            if (player.status !== "active") return [];
            if (card === SECOND_CHANCE && (target === seat || player.shield)) return [];
            return [target];
          });
          if (legal.length) {
            const kind = card === FREEZE ? "freeze" : card === FLIP_THREE ? "flip-three" : "second-chance";
            state.decision = { kind, seat, legal };
          } else {
            this.discard(cards.shift()!);
          }
          continue;
        }
        if (state.assigning.finishFlip) this.discard(FLIP_THREE);
        state.assigning = undefined;
      }

      if (state.forced) {
        const forced = state.forced;
        if (forced.left && state.seats[forced.seat].status === "active") {
          forced.left--;
          this.draw(forced.seat, forced);
        } else {
          state.forced = undefined;
          if (forced.delayed.length && state.seats[forced.seat].status === "active") {
            state.assigning = { seat: forced.seat, cards: forced.delayed, finishFlip: true };
          } else {
            this.discard(FLIP_THREE);
            for (const card of forced.delayed) this.discard(card);
          }
        }
        continue;
      }

      const assigned = state.scheduled.shift();
      if (assigned) {
        this.apply(assigned);
        continue;
      }

      const seat = state.cursor;
      state.cursor = (seat + 1) % state.seats.length;
      const player = state.seats[seat];
      if (player.status !== "active") continue;
      if (!player.cards.length && !player.shield) {
        this.draw(seat);
      } else {
        state.decision = { kind: "turn", seat, legal: [HIT, STAY] };
      }
    }
    return state.decision;
  }

  act(choice: number): void {
    const state = this.state;
    const decision = state.decision;
    if (!decision?.legal.includes(choice)) throw new Error(`Illegal choice: ${choice}`);
    state.decision = undefined;
    if (decision.kind === "turn") {
      if (choice === STAY) {
        state.seats[decision.seat].status = "stayed";
        state.active--;
        this.trace?.({ event: "stay", seat: decision.seat });
      } else {
        this.draw(decision.seat);
      }
      return;
    }

    const card = state.assigning!.cards.shift()!;
    this.trace?.({ event: "assign", seat: decision.seat, target: choice, card: CARD_NAMES[card] });
    if (card === SECOND_CHANCE) {
      state.seats[choice].shield = true;
    } else {
      state.scheduled.push({ target: choice, card });
    }
  }

  result(): Result {
    const { winner, seats, rounds } = this.state;
    if (winner === undefined) throw new Error("The match is still active.");
    return {
      winner, rounds, totals: seats.map(seat => seat.total),
      busts: seats.map(seat => seat.busts), flips: seats.map(seat => seat.flips),
    };
  }

  inventory(): number[] {
    const { deck, discards, seats, scheduled, assigning, forced } = this.state;
    const counts = CARD_COUNTS.map(() => 0);
    for (const card of deck) counts[card]++;
    for (const card of discards) counts[card]++;
    for (const { card } of scheduled) counts[card]++;
    for (const card of assigning?.cards ?? []) counts[card]++;
    if (assigning?.finishFlip) counts[FLIP_THREE]++;
    if (forced) {
      counts[FLIP_THREE]++;
      for (const card of forced.delayed) counts[card]++;
    }
    for (const seat of seats) {
      for (const card of seat.cards) counts[card]++;
      if (seat.shield) counts[SECOND_CHANCE]++;
    }
    return counts;
  }

  private discard(card: number): void {
    this.state.discards.push(card);
    this.state.discardCounts[card]++;
  }

  private apply({ target, card }: Assigned): void {
    const state = this.state;
    const player = state.seats[target];
    if (player.status !== "active") {
      this.discard(card);
    } else if (card === FREEZE) {
      player.cards.push(card);
      player.status = "frozen";
      state.active--;
      this.trace?.({ event: "freeze", seat: target });
    } else {
      state.forced = { seat: target, left: 3, delayed: [] };
      this.trace?.({ event: "flip-three", seat: target });
    }
  }

  private draw(index: number, forced?: Force): void {
    const state = this.state;
    if (!state.deck.length) {
      if (!state.discards.length) {
        state.exhausted = true;
        this.trace?.({ event: "exhausted" });
        return;
      }
      [state.deck, state.discards] = [state.discards, state.deck];
      [state.deckCounts, state.discardCounts] = [state.discardCounts, state.deckCounts];
      this.random.shuffle(state.deck);
      this.trace?.({ event: "reshuffle", cards: state.deck.length });
    }

    const card = state.deck.pop()!;
    state.deckCounts[card]--;
    this.trace?.({ event: "draw", seat: index, card: CARD_NAMES[card], forced: !!forced });
    const seat = state.seats[index];

    if (card <= LAST_NUMBER) {
      const bit = 1 << card;
      if (seat.numberMask & bit) {
        if (seat.shield) {
          seat.shield = false;
          this.discard(card);
          this.discard(SECOND_CHANCE);
          this.trace?.({ event: "saved", seat: index });
        } else {
          seat.cards.push(card);
          seat.status = "busted";
          seat.busts++;
          state.active--;
          this.trace?.({ event: "bust", seat: index });
        }
      } else {
        seat.cards.push(card);
        seat.numberMask |= bit;
        seat.numberCount++;
        seat.highCount += Number(card >= 8);
        seat.numberPoints += card;
        if (seat.numberCount === 7) {
          state.flip = index;
          seat.flips++;
        }
      }
    } else if (card <= DOUBLE) {
      seat.cards.push(card);
      if (card === DOUBLE) seat.doubled = true;
      else seat.plus += PLUSES[card - LAST_NUMBER - 1];
    } else if (card === SECOND_CHANCE && !seat.shield) {
      seat.shield = true;
    } else if (forced && card !== SECOND_CHANCE) {
      forced.delayed.push(card);
    } else {
      state.assigning = { seat: index, cards: [card] };
    }
  }

  private finishRound(): void {
    const state = this.state;
    for (const { card } of state.scheduled.splice(0)) this.discard(card);
    for (const card of state.assigning?.cards ?? []) this.discard(card);
    if (state.assigning?.finishFlip) this.discard(FLIP_THREE);
    state.assigning = undefined;
    if (state.forced) {
      this.discard(FLIP_THREE);
      for (const card of state.forced.delayed) this.discard(card);
      state.forced = undefined;
    }

    const points = state.seats.map((seat, i) => roundScore(seat) + (i === state.flip ? 15 : 0));
    state.rounds.push({ points, flip: state.flip });
    state.seats.forEach((seat, i) => { seat.total += points[i]; });
    const totals = state.seats.map(seat => seat.total);
    this.trace?.({ event: "round-end", round: this.round, points, totals, flip: state.flip });
    const high = Math.max(...totals);
    const leader = totals.indexOf(high);
    if (high >= WIN_SCORE && totals.lastIndexOf(high) === leader) {
      state.winner = leader;
      return;
    }

    state.seats = state.seats.map(seat => {
      for (const card of seat.cards) this.discard(card);
      if (seat.shield) this.discard(SECOND_CHANCE);
      return emptySeat(seat.total, seat.busts, seat.flips);
    });
    state.dealer = (state.dealer + 1) % state.seats.length;
    state.cursor = (state.dealer + 1) % state.seats.length;
    state.active = state.seats.length;
    state.flip = null;
    state.exhausted = false;
    this.trace?.({ event: "round-start", round: this.round + 1, dealer: state.dealer });
  }
}
