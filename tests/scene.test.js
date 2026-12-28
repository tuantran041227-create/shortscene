import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  applyChoice,
  beatAtTime,
  ensureBeatIds,
  nextBeatIndex,
  resolveChoiceNext,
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
  assert.equal(sceneDuration(scene), 15.2);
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

test("choice next branches to the named beat", () => {
  const shadowIndex = scene.beats.findIndex((beat) => beat.id === "shadow");
  const [moonlight, charge] = scene.beats[shadowIndex].choices;
  assert.equal(scene.beats[resolveChoiceNext(scene, shadowIndex, moonlight)].id, "fireflies");
  assert.equal(scene.beats[resolveChoiceNext(scene, shadowIndex, charge)].id, "bite");
});

test("beat next lets branches converge, null ends the scene", () => {
  const firefliesIndex = scene.beats.findIndex((beat) => beat.id === "fireflies");
  const biteIndex = scene.beats.findIndex((beat) => beat.id === "bite");
  assert.equal(scene.beats[nextBeatIndex(scene, firefliesIndex)].id, "ending");
  assert.equal(scene.beats[nextBeatIndex(scene, biteIndex)].id, "ending");
  assert.equal(nextBeatIndex(scene, 0, { next: null }), null);
  assert.equal(nextBeatIndex(scene, scene.beats.length - 1), null);
});

test("scenes without next keep linear fallthrough", () => {
  const legacy = structuredClone(scene);
  for (const beat of legacy.beats) {
    delete beat.next;
    for (const choice of beat.choices || []) delete choice.next;
  }
  assert.deepEqual(validateScene(legacy), []);
  assert.equal(resolveChoiceNext(legacy, 2, legacy.beats[2].choices[0]), 3);
  assert.equal(nextBeatIndex(legacy, 0), 1);
});

test("validation catches duplicate beat ids and unknown branch targets", () => {
  const broken = structuredClone(scene);
  broken.beats[1].id = broken.beats[0].id;
  broken.beats[2].choices[0].next = "nowhere";
  broken.beats[3].next = "also-nowhere";
  const errors = validateScene(broken);
  assert.ok(errors.some((error) => error.includes("Duplicate beat id")));
  assert.ok(errors.some((error) => error.includes("unknown beat id: nowhere")));
  assert.ok(errors.some((error) => error.includes("unknown beat id: also-nowhere")));
});

test("ensureBeatIds fills missing ids without rewriting existing ones", () => {
  const legacy = {
    title: "Legacy",
    theme: "village",
    characters: [{ id: "a", name: "A", emoji: "⭐", color: "#fff", side: "left" }],
    beats: [
      { speaker: "a", text: "One", action: "idle", duration: 1 },
      { id: "beat-2", speaker: "a", text: "Two", action: "idle", duration: 1 },
      { speaker: "a", text: "Three", action: "idle", duration: 1 },
    ],
  };
  ensureBeatIds(legacy);
  assert.deepEqual(
    legacy.beats.map((beat) => beat.id),
    ["beat-1", "beat-2", "beat-3"]
  );
  assert.deepEqual(validateScene(legacy), []);
});
