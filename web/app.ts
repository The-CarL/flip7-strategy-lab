import { lineups, nameOf, preferences, strategies } from "./data.ts";
import type { Interval, LeagueRow, Published, Replay, Reply, Request, Trial } from "./data.ts";
import type { Event } from "../src/game.ts";

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing page element: ${id}`);
  return node as T;
}

const strategyA = element<HTMLSelectElement>("strategy-a");
const strategyB = element<HTMLSelectElement>("strategy-b");
const flipA = element<HTMLSelectElement>("flip-a");
const flipB = element<HTMLSelectElement>("flip-b");
const players = element<HTMLSelectElement>("players");
const lineup = element<HTMLSelectElement>("lineup");
const deals = element<HTMLSelectElement>("blocks");
const startSeed = element<HTMLInputElement>("seed");
const replaySeed = element<HTMLInputElement>("replay-seed");
const focusStrategy = element<HTMLSelectElement>("focus-strategy");
const focusFlip = element<HTMLSelectElement>("focus-flip");
const opponentCount = element<HTMLSelectElement>("opponent-count");
const opponentChoices = element("opponent-choices");
const defaultOpponents = ["bank-four", "count-ev", "mlp-round", "bank-30", "tree-round"];
const seatChoices = Array.from({ length: 17 }, (_, i) => defaultOpponents[i % defaultOpponents.length]);
const runButton = element<HTMLButtonElement>("run");
const cancel = element<HTMLButtonElement>("cancel");
const status = element("run-status");
const progress = element<HTMLProgressElement>("run-progress");
const replayStatus = element("replay-status");
const loadButton = element<HTMLButtonElement>("load-replay");
const scrubber = element<HTMLInputElement>("scrubber");
const playButton = element<HTMLButtonElement>("play");
const prior = element<HTMLButtonElement>("previous");
const next = element<HTMLButtonElement>("next");
const situation = element<HTMLSelectElement>("situation");
const cohort = element<HTMLSelectElement>("cohort");
const percent = (value: number) => `${(100 * value).toFixed(1)}%`;
const count = (value: number) => value.toLocaleString("en-US");
const signed = (value: number) => value < 0 ? `−${Math.abs(value).toFixed(1)}` : `+${value.toFixed(1)}`;

function choices(select: HTMLSelectElement, options: Record<string, string>, selected: string) {
  select.replaceChildren(...Object.entries(options).map(([key, label]) => new Option(label, key)));
  select.value = selected;
}

function opponents() {
  return lineups[lineup.value as keyof typeof lineups].slice(0, Number(players.value) - 1);
}

function showMatchOpponents() {
  const options = seatChoices.slice(0, Number(opponentCount.value)).map((strategy, i) => {
    const label = document.createElement("label");
    const title = document.createElement("span");
    title.id = `opponent-label-${i + 1}`;
    title.textContent = `Opponent ${i + 1}`;
    const select = document.createElement("select");
    select.setAttribute("aria-labelledby", title.id);
    choices(select, strategies, strategy);
    select.addEventListener("change", () => { seatChoices[i] = select.value; });
    label.append(title, select);
    return label;
  });
  opponentChoices.replaceChildren(...options);
}

function showLineup() {
  element("lineup-detail").textContent = opponents().map(nameOf).join(" · ");
}

function bar(label: string, value: number, detail?: string) {
  const row = document.createElement("div");
  row.className = "bar-row";
  const text = document.createElement("span");
  const metric = document.createElement("strong");
  const track = document.createElement("progress");
  text.textContent = label;
  metric.textContent = percent(value);
  track.max = 100;
  track.value = 100 * value;
  track.setAttribute("aria-label", `${label} win rate ${metric.textContent}`);
  row.append(text, metric, track);
  if (detail) {
    const note = document.createElement("small");
    note.textContent = detail;
    row.append(note);
  }
  return row;
}

function intervalLine(interval: Interval) {
  return `${signed(interval.mean * 100)} percentage points · 95% interval ${signed(interval.lower * 100)} to ${signed(interval.upper * 100)}`;
}

function showLeague(rows: LeagueRow[], total: number, label: string, interval?: Interval) {
  element("result-source").textContent = label;
  element("match-count").textContent = `${count(total)} matches`;
  element("bars").replaceChildren(...rows.map(row => bar(nameOf(row.name), row.win.mean,
    `${percent(row.bustRate)} rounds busted · ${percent(row.flipRate)} rounds flipped seven`)));
  const difference = element("difference");
  difference.hidden = !interval;
  if (interval) difference.textContent = `A − B ${intervalLine(interval)}`;
}

function workerFor(command: Request, onReply: (reply: Reply) => void, onError: (message: string) => void) {
  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.addEventListener("message", (event: MessageEvent<Reply>) => {
    if (event.data.kind === "error") {
      onError(event.data.message);
      return;
    }
    onReply(event.data);
  });
  worker.addEventListener("error", () => onError("The simulation worker could not start."));
  worker.postMessage(command);
  return worker;
}

let tournamentWorker: Worker | undefined;
let liveResults = false;

function stopRun(message: string) {
  tournamentWorker?.terminate();
  tournamentWorker = undefined;
  runButton.disabled = false;
  cancel.hidden = true;
  status.textContent = message;
}

function runTournament(event: SubmitEvent) {
  event.preventDefault();
  const names = [strategyA.value + flipA.value, strategyB.value + flipB.value];
  if (names[0] === names[1]) {
    status.textContent = "Choose different strategies or Flip Three preferences.";
    return;
  }
  const trial: Trial = {
    players: Number(players.value), seed: startSeed.valueAsNumber, blocks: Number(deals.value),
    names, opponents: opponents(),
  };
  runButton.disabled = true;
  cancel.hidden = false;
  progress.hidden = false;
  progress.max = trial.blocks;
  progress.value = 0;
  status.textContent = "Starting simulation…";
  try {
    tournamentWorker = workerFor({ kind: "run", trial }, reply => {
      if (reply.kind !== "progress") return;
      liveResults = true;
      progress.value = reply.blocks;
      const complete = reply.blocks === trial.blocks;
      const label = complete ? "YOUR COMPLETED RUN" : "YOUR RUN IN PROGRESS";
      showLeague(reply.result.rows, reply.result.games, label,
        reply.blocks >= 16 ? reply.result.differences[0].winDifference : undefined);
      const message = `${reply.blocks} of ${trial.blocks} deals · starting seed ${trial.seed}`;
      if (complete) stopRun(message);
      else status.textContent = message;
    }, stopRun);
  } catch {
    stopRun("The simulation worker could not start.");
  }
}

let replayWorker: Worker | undefined;
let currentReplay: Replay | undefined;
let cursor = 0;
let timer: ReturnType<typeof setInterval> | undefined;

function describe(event: Event, replay: Replay) {
  const seat = `Seat ${Number(event.seat) + 1}`;
  switch (event.event) {
    case "round-start": return `Seat ${Number(event.dealer) + 1} deals round ${event.round}.`;
    case "draw": return `${seat} draws ${event.card}${event.forced ? " during Flip Three" : ""}.`;
    case "assign": return `${seat} gives ${event.card} to ${event.seat === event.target ? "itself" : `Seat ${Number(event.target) + 1}`}.`;
    case "stay": return `${seat} stays.`;
    case "freeze": return `${seat} is frozen and banks its points.`;
    case "flip-three": return `${seat} starts a Flip Three.`;
    case "bust": return `${seat} busts and scores zero this round.`;
    case "saved": return `Second Chance saves ${seat.toLowerCase()} from a bust.`;
    case "reshuffle": return `The discard pile is shuffled into a new deck of ${event.cards} cards.`;
    case "exhausted": return "The round is scored as both piles are empty.";
    case "round-end": {
      if (cursor === replay.events.length - 1) {
        const winner = replay.result.winner;
        return `Seat ${winner + 1} wins with ${replay.result.totals[winner]} points.`;
      }
      return event.flip === null ? "The round is scored." : `Seat ${Number(event.flip) + 1} flips seven and ends the round.`;
    }
    default: return "The replay advances.";
  }
}

function pause() {
  clearInterval(timer);
  timer = undefined;
  playButton.textContent = "Play";
}

function seek(index: number) {
  const replay = currentReplay;
  if (!replay) return;
  cursor = Math.max(0, Math.min(index, replay.events.length - 1));
  let totals = replay.names.map(() => 0);
  let round = 1;
  for (let i = 0; i <= cursor; i++) {
    const event = replay.events[i];
    if (event.event === "round-start") round = Number(event.round);
    if (event.event === "round-end") totals = event.totals as number[];
  }
  element("replay-scores").replaceChildren(...replay.names.map((name, seat) => {
    const entry = document.createElement("div");
    entry.className = "seat-score";
    const label = document.createElement("small");
    const policy = document.createElement("span");
    const points = document.createElement("strong");
    label.textContent = seat === 0 ? "FOCUS · SEAT 1" : `SEAT ${seat + 1}`;
    policy.textContent = nameOf(name);
    points.textContent = `${totals[seat]} pts`;
    entry.append(label, policy, points);
    return entry;
  }));
  element("replay-round").textContent = `ROUND ${round}`;
  element("replay-event").textContent = describe(replay.events[cursor], replay);
  element("event-number").textContent = `${cursor + 1} / ${replay.events.length}`;
  scrubber.value = String(cursor);
  prior.disabled = cursor === 0;
  next.disabled = cursor === replay.events.length - 1;
  if (next.disabled) pause();
}

function loadReplay(event?: SubmitEvent) {
  event?.preventDefault();
  pause();
  const names = [focusStrategy.value + focusFlip.value, ...seatChoices.slice(0, Number(opponentCount.value))];
  const seed = replaySeed.value === "" ? crypto.getRandomValues(new Uint32Array(1))[0] : replaySeed.valueAsNumber;
  replayWorker?.terminate();
  loadButton.disabled = true;
  replayStatus.textContent = "Loading replay…";
  const finish = (message: string) => {
    replayWorker?.terminate();
    replayWorker = undefined;
    loadButton.disabled = false;
    replayStatus.textContent = message;
  };
  try {
    replayWorker = workerFor({ kind: "replay", seed, names }, reply => {
      if (reply.kind !== "replay") return;
      currentReplay = reply.replay;
      scrubber.max = String(reply.replay.events.length - 1);
      element("replay-content").hidden = false;
      seek(0);
      finish(`Seed ${reply.replay.seed} · ${reply.replay.result.rounds.length} rounds`);
    }, finish);
  } catch {
    finish("The replay worker could not start.");
  }
}

let published: Published | undefined;
const advice: Record<string, string> = {
  behind: "Consider taking it. In both sets, extra draws improved the chance of catching a player who had already banked 200 or more.",
  low: "Passing is a sound default on a small unprotected hand. These two sets gave close results.",
  high: "Pass on a lone high number without protection. More copies of high numbers can still be in the deck.",
  middle: "Pass with two or three unprotected numbers. The forced draws mean more risk of busting.",
  full: "Pass with four or five unprotected numbers. This was the clearest downside to taking it yourself.",
  shield: "Second Chance softens the risk. In these results it did little on its own to favor taking the three cards.",
  six: "Six-card situations occurred rarely. Match results in this small sample were uncertain.",
};

function showCase() {
  if (!published) return;
  const set = published.cases[Number(cohort.value)];
  const row = set.rows[situation.value];
  element("case-advice").textContent = advice[situation.value];
  element("case-bars").replaceChildren(bar("Pass to an opponent", row.opponentWin), bar("Take it yourself", row.selfWin));
  element("case-difference").textContent = `Take − pass ${intervalLine(row.winDifference)}`;
  element("case-size").textContent = `${count(row.decisions)} sampled decisions · ${set.label.toLowerCase()} group`;
}

choices(focusStrategy, strategies, "watch-high");
choices(focusFlip, preferences, "");
choices(opponentCount, Object.fromEntries(Array.from({ length: 16 }, (_, i) => [i + 2, String(i + 2)])), "3");
showMatchOpponents();
opponentCount.addEventListener("change", showMatchOpponents);
choices(strategyA, strategies, "watch-high");
choices(strategyB, strategies, "count-ev");
choices(flipA, preferences, "");
choices(flipB, preferences, "");
showLineup();
players.addEventListener("change", showLineup);
lineup.addEventListener("change", showLineup);
element<HTMLFormElement>("tournament-form").addEventListener("submit", runTournament);
cancel.addEventListener("click", () => {
  stopRun("Simulation cancelled. Completed deals remain on screen.");
  if (progress.value) element("result-source").textContent = "YOUR PARTIAL RUN";
});
element<HTMLFormElement>("replay-form").addEventListener("submit", loadReplay);
prior.addEventListener("click", () => { pause(); seek(cursor - 1); });
next.addEventListener("click", () => { pause(); seek(cursor + 1); });
element("skip-result").addEventListener("click", () => {
  if (currentReplay) seek(currentReplay.events.length - 1);
});
scrubber.addEventListener("input", () => { pause(); seek(scrubber.valueAsNumber); });
playButton.addEventListener("click", () => {
  if (timer) return pause();
  if (currentReplay && cursor === currentReplay.events.length - 1) seek(0);
  playButton.textContent = "Pause";
  timer = setInterval(() => seek(cursor + 1), 360);
});
situation.addEventListener("change", showCase);
cohort.addEventListener("change", showCase);

fetch(new URL("../benchmarks.json", import.meta.url)).then(response => {
  if (!response.ok) throw new Error("Published data unavailable.");
  return response.json() as Promise<Published>;
}).then(data => {
  published = data;
  if (!liveResults) showLeague(data.benchmark.rows, data.benchmark.games, "PUBLISHED FOUR-PLAYER BENCHMARK");
  choices(situation, Object.fromEntries(Object.entries(data.cases[0].rows).map(([key, row]) => [key, row.label])), "behind");
  showCase();
}).catch(() => {
  element("case-advice").textContent = "Published data could not be loaded. Reload to try again.";
});
