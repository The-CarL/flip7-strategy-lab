import { PLUSES } from "../src/cards.ts";
import { TABLETOP } from "../src/strategies.ts";
import { advise, decisions } from "./coach-advice.ts";
import type { CoachPosition } from "./coach-advice.ts";
import { strategies } from "./data.ts";

const storageKey = "flip7-table-coach";
const numberOptions = Array.from({ length: 13 }, (_, value) => value);
const empty = (): CoachPosition => ({
  numbers: [], additions: [], doubled: false, shield: false, strategy: "watch-high",
  decision: "turn", alone: false, behindBanked: false,
});

function restore(): CoachPosition {
  const fallback = empty();
  try {
    const saved: Partial<CoachPosition> | null = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (!saved) return fallback;
    const approved = (selected: unknown, options: readonly number[]) =>
      Array.isArray(selected) ? options.filter(value => selected.includes(value)) : [];
    return {
      numbers: approved(saved.numbers, numberOptions).slice(0, 7),
      additions: approved(saved.additions, PLUSES),
      doubled: saved.doubled === true, shield: saved.shield === true,
      strategy: saved.strategy && TABLETOP.includes(saved.strategy) ? saved.strategy : fallback.strategy,
      decision: saved.decision && decisions.includes(saved.decision) ? saved.decision : fallback.decision,
      alone: saved.alone === true, behindBanked: saved.behindBanked === true,
    };
  } catch {
    return fallback;
  }
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const rule = element<HTMLSelectElement>("coach-strategy");
const decision = element<HTMLSelectElement>("coach-decision");
const shield = element<HTMLInputElement>("coach-shield");
const alone = element<HTMLInputElement>("coach-alone");
const chase = element<HTMLInputElement>("coach-chase");
const state = restore();

function button(text: string, accessible: string, action: () => void) {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = text;
  node.setAttribute("aria-label", accessible);
  node.addEventListener("click", () => { action(); show(); });
  return node;
}

function toggle(values: number[], value: number) {
  const index = values.indexOf(value);
  if (index === -1) values.push(value);
  else values.splice(index, 1);
}

const numberButtons = numberOptions.map(value => button(String(value), `Number ${value}`, () => {
  toggle(state.numbers, value);
}));
const additions = PLUSES.map(value => button(`+${value}`, `Add ${value} points`, () => toggle(state.additions, value)));
const double = button("×2", "Double the number points", () => { state.doubled = !state.doubled; });

function press(button: HTMLButtonElement, selected: boolean) {
  button.setAttribute("aria-pressed", String(selected));
}

function show() {
  for (const [value, button] of numberButtons.entries()) {
    const selected = state.numbers.includes(value);
    press(button, selected);
    button.disabled = state.numbers.length === 7 && !selected;
  }
  additions.forEach((button, index) => press(button, state.additions.includes(PLUSES[index])));
  press(double, state.doubled);
  element("coach-action-settings").hidden = state.decision !== "flip-three" && state.decision !== "freeze";
  element("chase-label").hidden = state.decision !== "flip-three";
  const advice = advise(state);
  element("coach-points").textContent = String(advice.points);
  element("coach-advice").textContent = advice.action;
  element("coach-reason").textContent = advice.reason;
  try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch { /* The current tab remains usable. */ }
}

function syncControls() {
  rule.value = state.strategy;
  decision.value = state.decision;
  shield.checked = state.shield;
  alone.checked = state.alone;
  chase.checked = state.behindBanked;
}

rule.replaceChildren(...TABLETOP.map(key => new Option(strategies[key], key)));
element("coach-numbers").replaceChildren(...numberButtons);
element("coach-pluses").replaceChildren(...additions, double);
syncControls();
element("coach-form").addEventListener("submit", event => event.preventDefault());
element("coach-form").addEventListener("change", () => {
  state.strategy = rule.value as CoachPosition["strategy"];
  state.decision = decision.value as CoachPosition["decision"];
  state.shield = shield.checked;
  state.alone = alone.checked;
  state.behindBanked = chase.checked;
  show();
});
element("coach-reset").addEventListener("click", () => {
  Object.assign(state, { ...empty(), strategy: state.strategy });
  syncControls();
  show();
});
show();
