import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { buildStandaloneHtml, slugify } from "../src/export.js";
import { choiceButtonRects, drawScene } from "../src/render.js";

const branchScene = {
  title: "Sunset Branch",
  theme: "sunset",
  characters: [
    { id: "mira", name: "Mira", emoji: "🧙", color: "#8b5cf6", side: "left" },
    { id: "bram", name: "Bram", emoji: "🛡️", color: "#f59e0b", side: "right" },
  ],
  beats: [
    {
      id: "shadow",
      speaker: "mira",
      text: "A shadow blocks the bridge. What do we do?",
      action: "attack",
      duration: 1,
      choices: [
        { label: "Cast Moonlight", result: "Fireflies everywhere.", score: 20, hp: 0, next: "good" },
        { label: "Charge through", result: "Teeth marks on the shield.", score: 10, hp: -15, next: "bad" },
      ],
    },
    { id: "bad", speaker: "bram", text: "Ouch.", action: "shake", duration: 1, next: "ending" },
    { id: "good", speaker: "bram", text: "Beautiful.", action: "heal", duration: 1, next: "ending" },
    { id: "ending", speaker: "mira", text: "We made it.", action: "hop", duration: 1 },
  ],
};

/** Minimal recording 2D context: captures every fillText call. */
function fakeContext() {
  const texts = [];
  const gradient = { addColorStop() {} };
  const ctx = {
    texts,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "",
    font: "",
    textAlign: "",
    globalAlpha: 1,
    createLinearGradient: () => gradient,
    measureText: (text) => ({ width: String(text).length * 10 }),
    fillText: (text) => texts.push(String(text)),
    fillRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    roundRect() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
  };
  return ctx;
}

test("slugify keeps filenames safe", () => {
  assert.equal(slugify("The Moon Gate!"), "the-moon-gate");
  assert.equal(slugify(""), "shortscene");
});

test("choice buttons and result are painted on the canvas", () => {
  const choiceCtx = fakeContext();
  drawScene(choiceCtx, branchScene, {
    beatIndex: 0,
    beatTime: 0.8,
    time: 1,
    hp: 100,
    score: 0,
    progress: 0.2,
    overlay: { type: "choices", choices: branchScene.beats[0].choices, selectedIndex: -1 },
  });
  assert.ok(choiceCtx.texts.some((text) => text.includes("CHỌN ĐI")));
  assert.ok(choiceCtx.texts.some((text) => text.includes("1. Cast Moonlight")));
  assert.ok(choiceCtx.texts.some((text) => text.includes("2. Charge through")));

  const resultCtx = fakeContext();
  drawScene(resultCtx, branchScene, {
    beatIndex: 2,
    beatTime: 0.2,
    time: 1,
    hp: 100,
    score: 20,
    progress: 0.5,
    overlay: { type: "result", label: "Cast Moonlight", text: "Fireflies everywhere." },
  });
  assert.ok(resultCtx.texts.some((text) => text.includes("Cast Moonlight")));
  assert.ok(resultCtx.texts.some((text) => text.includes("Fireflies everywhere.")));
});

test("standalone HTML embeds the shared renderer, theme and branching", () => {
  const html = buildStandaloneHtml(branchScene);
  // Scene data keeps its own theme and branch targets.
  assert.ok(html.includes('"theme":"sunset"'));
  assert.ok(html.includes('"next":"good"'));
  assert.ok(html.includes('"next":"bad"'));
  // Sunset palette from the shared renderer, not a hardcoded night scene.
  assert.ok(html.includes("#fb923c"));
  // The exact renderer + logic functions the studio runs.
  for (const name of [
    "drawScene",
    "drawBackground",
    "drawCharacter",
    "drawChoiceOverlay",
    "drawResultOverlay",
    "choiceButtonRects",
    "nextBeatIndex",
    "applyChoice",
  ]) {
    assert.ok(html.includes(`function ${name}`), `missing ${name}`);
  }
  // Action animation code travels with the export.
  assert.ok(html.includes('action === "attack"'));
  assert.ok(html.includes('action === "heal"'));
  // No reduced DOM-choice player left behind.
  assert.ok(!html.includes("getElementById('choices')"));
  assert.ok(!html.includes('getElementById("choices")'));
});

/** Run the exported file's script against a fake DOM/canvas. */
function runStandalone(scene) {
  const html = buildStandaloneHtml(scene);
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const ctx = fakeContext();
  const listeners = {};
  const canvas = {
    width: 540,
    height: 960,
    getContext: () => ctx,
    addEventListener: (type, handler) => {
      listeners[`canvas:${type}`] = handler;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 540, height: 960 }),
  };
  const playButton = {
    textContent: "",
    addEventListener: (type, handler) => {
      listeners[`play:${type}`] = handler;
    },
  };
  let now = 0;
  let rafCallback = null;
  const sandbox = {
    console,
    document: {
      getElementById: (id) => (id === "stage" ? canvas : playButton),
      addEventListener: (type, handler) => {
        listeners[`document:${type}`] = handler;
      },
    },
    performance: { now: () => now },
    requestAnimationFrame: (callback) => {
      rafCallback = callback;
    },
  };
  vm.runInNewContext(script, sandbox);
  const step = (ms) => {
    now += ms;
    const callback = rafCallback;
    rafCallback = null;
    callback(now);
  };
  const stepSeconds = (seconds) => {
    for (let elapsed = 0; elapsed < seconds; elapsed += 0.05) step(50);
  };
  return { ctx, listeners, player: sandbox.ShortScenePlayer, stepSeconds };
}

test("standalone player branches, shows the result and converges", () => {
  const { ctx, player, stepSeconds } = runStandalone(branchScene);
  player.play();
  stepSeconds(0.8);
  assert.equal(player.getState().waitingForChoice, true);
  assert.ok(ctx.texts.some((text) => text.includes("1. Cast Moonlight")));

  assert.equal(player.choose(0), true);
  const afterChoice = player.getState();
  assert.equal(afterChoice.beatId, "good");
  assert.equal(afterChoice.score, 20);
  assert.equal(afterChoice.overlay.type, "result");
  assert.equal(afterChoice.overlay.text, "Fireflies everywhere.");
  assert.ok(ctx.texts.some((text) => text.includes("Fireflies everywhere.")));

  stepSeconds(1.1);
  assert.equal(player.getState().beatId, "ending");
  stepSeconds(1.1);
  assert.equal(player.getState().ended, true);
});

test("standalone player accepts canvas clicks on the drawn buttons", () => {
  const { listeners, player, stepSeconds } = runStandalone(branchScene);
  player.play();
  stepSeconds(0.8);
  const [first, second] = choiceButtonRects(2);
  // Clicking outside the buttons does nothing.
  listeners["canvas:click"]({ clientX: 5, clientY: 5 });
  assert.equal(player.getState().waitingForChoice, true);
  // Second drawn button branches to the "bad" beat and costs HP.
  listeners["canvas:click"]({
    clientX: second.x + second.width / 2,
    clientY: second.y + second.height / 2,
  });
  const state = player.getState();
  assert.equal(state.beatId, "bad");
  assert.equal(state.hp, 85);
  assert.equal(state.overlay.text, "Teeth marks on the shield.");
  void first;
});
