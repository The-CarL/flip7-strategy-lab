import { readFileSync } from "node:fs";
import { parseModels } from "./models.ts";

export function loadModels(path: string) {
  return parseModels(readFileSync(path, "utf8"));
}
