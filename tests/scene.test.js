import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  applyChoice,
  beatAtTime,
  sceneDuration,
  validateScene,
} from "../src/scene.js";

const scene = JSON.parse(
  await readFile(new URL("../examples/rpg-quest.json", import.meta.url), "utf8")
);

test("example scene is valid", () => {
  assert.deepEqual(validateScene(scene), []);
});

test("duration and beat lookup agree", () => {
  assert.equal(sceneDuration(scene), 10.4);
  assert.equal(beatAtTime(scene, 0).index, 0);
  assert.equal(beatAtTime(scene, 5).index, 2);
  assert.equal(beatAtTime(scene, 999).index, scene.beats.length - 1);
});

test("choices clamp HP and score", () => {
  assert.deepEqual(
    applyChoice({ hp: 95, score: 5 }, { hp: 20, score: -10, result: "ok" }),
    { hp: 100, score: 0, result: "ok" }
  );
});

test("validation catches unknown speakers and empty choices", () => {
  const broken = structuredClone(scene);
  broken.beats[0].speaker = "missing";
  broken.beats[2].choices[0].label = "";
  const errors = validateScene(broken);
  assert.ok(errors.some((error) => error.includes("unknown speaker")));
  assert.ok(errors.some((error) => error.includes("empty choice")));
});
