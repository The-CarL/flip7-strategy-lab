export const LAST_NUMBER = 12;
export const DOUBLE = 18;
export const FREEZE = 19;
export const FLIP_THREE = 20;
export const SECOND_CHANCE = 21;
export const PLUSES = [2, 4, 6, 8, 10] as const;

export const CARD_COUNTS: readonly number[] = Object.freeze([
  1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
  1, 1, 1, 1, 1, 1, 3, 3, 3,
]);

export const CARD_NAMES = [
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12",
  "+2", "+4", "+6", "+8", "+10", "x2", "Freeze", "Flip Three", "Second Chance",
] as const;

export function mixSeed(...parts: number[]): number {
  let mixed = 0x9e3779b9;
  for (const part of parts) {
    mixed = Math.imul(mixed ^ part, 0x85ebca6b);
    mixed ^= mixed >>> 13;
    mixed = Math.imul(mixed, 0xc2b2ae35);
    mixed ^= mixed >>> 16;
  }
  return mixed >>> 0;
}

export class Random {
  state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let value = this.state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  }

  int(limit: number): number {
    return Math.floor(this.next() * limit);
  }

  shuffle<T>(values: T[]): void {
    for (let i = values.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [values[i], values[j]] = [values[j], values[i]];
    }
  }
}
