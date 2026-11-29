import { mixSeed } from "../src/cards.ts";
import { getPolicy, league, match, summarize } from "../src/experiments.ts";
import type { MatchBlock } from "../src/experiments.ts";
import { Game } from "../src/game.ts";
import type { Event } from "../src/game.ts";
import { parseModels } from "../src/models.ts";
import { panelFor } from "./data.ts";
import type { Reply, Request } from "./data.ts";

const send = (reply: Reply) => postMessage(reply);
const models = fetch(new URL("../models.json", self.location.href))
  .then(response => {
    if (!response.ok) throw new Error("The strategy models could not be loaded.");
    return response.text();
  })
  .then(parseModels);

self.addEventListener("message", async (message: MessageEvent<Request>) => {
  try {
    const artifact = await models;
    const command = message.data;
    if (command.kind === "replay") {
      const { names, seed } = command;
      const events: Event[] = [];
      const game = Game.start({ players: names.length, seed, trace: event => events.push(event) });
      const result = match(game, names.map(name => getPolicy(name, artifact)), mixSeed(seed, 0xca17));
      send({ kind: "replay", replay: { seed, names, events, result } });
      return;
    }

    const trial = command.trial;
    const paired: MatchBlock[] = [];
    const chunkSize = 8;
    for (let offset = 0; offset < trial.blocks; offset += chunkSize) {
      const panel = panelFor(trial, offset, Math.min(chunkSize, trial.blocks - offset));
      paired.push(...league(panel, trial.names, artifact));
      const result = summarize(panelFor(trial, 0, trial.blocks), trial.names, paired,
        [[trial.names[0], trial.names[1]]]);
      send({ kind: "progress", blocks: paired.length, result });
    }
  } catch (error) {
    send({ kind: "error", message: error instanceof Error ? error.message : "The simulation stopped." });
  }
});
