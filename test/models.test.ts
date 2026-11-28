import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { predict } from "../src/models.ts";
import { loadModels } from "../src/model-file.ts";

test("exported TypeScript inference agrees with Python for each trained model", () => {
  const path = new URL("../models/trained.json", import.meta.url);
  const { models } = loadModels(path.pathname);
  const artifact = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(artifact.fixtures.length >= 4 * 8);
  for (const { name, input, expected } of artifact.fixtures) {
    assert.ok(Math.abs(predict(models[name], input) - expected) < 1e-10, name);
  }
});
