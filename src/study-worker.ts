import { parentPort, workerData } from "node:worker_threads";
import { league } from "./experiments.ts";
import { loadModels } from "./models.ts";

const { panel, names, models } = workerData;
parentPort!.postMessage(league(panel, names, loadModels(models)));
