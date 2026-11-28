import { parentPort, workerData } from "node:worker_threads";
import { league } from "./experiments.ts";
import { flipCases } from "./flip-three-study.ts";
import { loadModels } from "./model-file.ts";

const { panel, names, models, situations } = workerData;
const artifact = loadModels(models);
parentPort!.postMessage(situations ? flipCases(situations, artifact) : league(panel, names, artifact));
