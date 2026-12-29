import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateScene } from "../src/scene.js";
import {
  beatSpeechText,
  estimateSyllables,
  mouthOpenAmount,
  normalizeVoiceSettings,
  pickVoice,
} from "../src/voice.js";
import { drawMouth, drawScene } from "../src/render.js";
import { buildStandaloneHtml } from "../src/export.js";
import { planModelStorage } from "../src/model3d.js";
import {
  buildBlenderScript,
  buildGodotFiles,
  buildGodotZip,
  crc32,
  createZip,
} from "../src/engine-export.js";
import { STRINGS } from "../src/i18n.js";

const GLB = "data:model/gltf-binary;base64,Z2xURg==";

function phase2Scene() {
  return {
    title: "Phase 2",
    theme: "night",
    voice: { enabled: true, lang: "vi-VN", voiceURI: "", rate: 1.1, pitch: 0.9, readCaption: true },
    characters: [
      {
        id: "mit", name: "Mít", emoji: "🧢", color: "#14b8a6", side: "left",
        mouthX: 4, mouthY: -110,
        model: { name: "mit.glb", format: "glb", sessionOnly: false, dataUrl: GLB, scale: 1.2, rotationY: 35 },
      },
      { id: "ban", name: "Bạn", emoji: "⭐", color: "#f59e0b", side: "right" },
    ],
    beats: [
      { id: "mo", speaker: "mit", text: "Chào bạn, mình nói đây!", action: "hop", duration: 2.4 },
      { id: "phu-de", speaker: "ban", text: "", caption: "Chỉ có phụ đề thôi.", action: "idle", duration: 2 },
      {
        id: "chon", speaker: "mit", text: "Đánh hay chạy?", action: "idle", duration: 3,
        choices: [
          { label: "Đánh", result: "Thắng!", score: 20, hp: 0, next: "thang" },
          { label: "Chạy", result: "Thoát!", score: 5, hp: -5, next: "thang" },
        ],
      },
      { id: "thang", speaker: "ban", text: "Xong rồi!", action: "heal", duration: 2 },
    ],
  };
}

test("voice selection prefers saved voice, then Vietnamese", () => {
  const voices = [
    { name: "English", lang: "en-US", voiceURI: "en", default: true },
    { name: "Tiếng Việt", lang: "vi-VN", voiceURI: "vi" },
    { name: "Other VI", lang: "vi", voiceURI: "vi2" },
  ];
  assert.equal(pickVoice(voices, {}).voiceURI, "vi");
  assert.equal(pickVoice(voices, { voiceURI: "en" }).voiceURI, "en");
  assert.equal(pickVoice(voices, { voiceURI: "missing" }).voiceURI, "vi");
  assert.equal(pickVoice([voices[0]], {}).voiceURI, "en");
  assert.equal(pickVoice([], {}), null);
  assert.equal(normalizeVoiceSettings({ rate: 9, pitch: -1 }).rate, 2);
  assert.equal(normalizeVoiceSettings({ rate: 9, pitch: -1 }).pitch, 0);
});

test("mouth flap is deterministic and follows syllable rhythm", () => {
  const text = "Chào bạn, mình nói đây!";
  assert.ok(estimateSyllables(text) >= 5);
  const samples = [0.05, 0.18, 0.31, 0.44, 0.57, 0.7].map((t) =>
    mouthOpenAmount(text, t, { duration: 2.4 })
  );
  assert.ok(samples.some((value) => value > 0.35), samples.join(","));
  assert.ok(samples.every((value) => value >= 0 && value <= 1));
  assert.equal(mouthOpenAmount(text, 0.3, {}), mouthOpenAmount(text, 0.3, {}));
  assert.equal(mouthOpenAmount(text, 99, {}), 0);
  assert.equal(mouthOpenAmount("", 0.2, {}), 0);
  // Faster rate finishes sooner.
  assert.equal(mouthOpenAmount(text, 1.4, { rate: 2 }), 0);
});

test("speech text falls back to caption", () => {
  assert.equal(beatSpeechText({ text: "Thoại", caption: "Phụ đề" }, {}), "Thoại");
  assert.equal(beatSpeechText({ text: "", caption: "Phụ đề" }, {}), "Phụ đề");
  assert.equal(beatSpeechText({ text: "", caption: "Phụ đề" }, { readCaption: false }), "");
});

test("phase 2 fields validate, broken ones are flagged", () => {
  assert.deepEqual(validateScene(phase2Scene()), []);
  const broken = phase2Scene();
  broken.voice.rate = 5;
  broken.voice.lang = "not a lang!";
  broken.characters[0].mouthX = 999;
  broken.characters[0].model = { name: "x.obj", format: "obj", scale: 99, rotationY: 9999 };
  broken.characters[1].model = {
    name: "scene.gltf", format: "gltf",
    dataUrl: "data:model/gltf+json;base64,e30=",
  };
  const errors = validateScene(broken);
  for (const fragment of ["Voice rate", "Voice lang", "mouthX", "model format", "model scale", "rotationY", "session-only"]) {
    assert.ok(errors.some((error) => error.includes(fragment)), `${fragment}: ${errors.join(" | ")}`);
  }
});

test("model storage plan: small GLB stored, GLTF and big GLB session-only", () => {
  assert.deepEqual(planModelStorage({ name: "a.glb", size: 1000 }),
    { ok: true, reason: "glb-stored", format: "glb", sessionOnly: false });
  assert.equal(planModelStorage({ name: "a.gltf", size: 1000 }).sessionOnly, true);
  assert.equal(planModelStorage({ name: "a.glb", size: 9_000_000 }).sessionOnly, true);
  assert.equal(planModelStorage({ name: "a.obj", size: 1000 }).ok, false);
});

test("renderer draws an open mouth for the speaking character", () => {
  const ellipses = [];
  const gradient = { addColorStop() {} };
  const ctx = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "", font: "",
    textAlign: "", globalAlpha: 1,
    createLinearGradient: () => gradient,
    measureText: (text) => ({ width: String(text).length * 10 }),
    fillText() {}, fillRect() {}, drawImage() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    arc() {}, ellipse(x, y, rx, ry) { ellipses.push({ x, y, rx, ry }); },
    roundRect() {}, fill() {}, stroke() {}, save() {}, restore() {},
    translate() {}, rotate() {}, scale() {},
  };
  drawMouth(ctx, 0, 0, 1, 30);
  assert.ok(ellipses.some((e) => e.ry > 8));
  ellipses.length = 0;
  drawScene(ctx, phase2Scene(), { beatIndex: 0, beatTime: 0.4, time: 1, mouthOpen: 0.9 });
  assert.ok(ellipses.length >= 3);
});

test("standalone HTML carries TTS + mouth flap, strips model binary", () => {
  const html = buildStandaloneHtml(phase2Scene());
  for (const fragment of [
    "speechSynthesis",
    "SpeechSynthesisUtterance",
    "function pickVoice",
    "function mouthOpenAmount",
    "function drawMouth",
    'id="voice"',
    "Lồng tiếng",
  ]) {
    assert.ok(html.includes(fragment), fragment);
  }
  assert.ok(!html.includes(GLB), "model data URL must not be embedded");
  assert.ok(html.includes("mit.glb"), "model metadata stays");
});

test("Godot pack contains project, scene, branch logic and choices", () => {
  const files = buildGodotFiles(phase2Scene());
  const byName = Object.fromEntries(files.map((file) => [file.name, file.content]));
  assert.deepEqual(Object.keys(byName).sort(),
    ["README.md", "main.gd", "main.tscn", "project.godot", "scene.json"]);
  assert.ok(byName["project.godot"].includes('run/main_scene="res://main.tscn"'));
  assert.ok(byName["main.tscn"].includes('path="res://main.gd"'));
  assert.ok(byName["main.gd"].includes("func _resolve_next"));
  assert.ok(byName["main.gd"].includes('choice.has("next")'));
  assert.ok(byName["main.gd"].includes("Button.new()"));
  const scene = JSON.parse(byName["scene.json"]);
  assert.equal(scene.beats[2].choices[0].next, "thang");
  assert.equal(scene.characters[0].model.dataUrl, undefined);
  assert.ok(byName["README.md"].includes("Godot 4"));

  const zip = buildGodotZip(phase2Scene());
  assert.equal(zip[0], 0x50); // P
  assert.equal(zip[1], 0x4b); // K
  const text = new TextDecoder().decode(zip);
  for (const name of ["project.godot", "main.gd", "scene.json"]) {
    assert.ok(text.includes(name), name);
  }
  // Store-only zip round-trips through Python's zipfile when available.
  const dir = mkdtempSync(join(tmpdir(), "shortscene-godot-"));
  const zipPath = join(dir, "pack.zip");
  writeFileSync(zipPath, zip);
  const listing = execFileSync("python3", [
    "-c",
    "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip()); print(','.join(sorted(z.namelist())))",
    zipPath,
  ], { encoding: "utf8" });
  assert.ok(listing.includes("None"));
  assert.ok(listing.includes("main.gd,main.tscn,project.godot,README.md,scene.json") ||
            listing.includes("README.md,main.gd,main.tscn,project.godot,scene.json"));
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.ok(createZip([{ name: "a.txt", content: "hi" }]).length > 50);
});

test("Blender script compiles and contains beats, camera and choices", () => {
  const script = buildBlenderScript(phase2Scene());
  for (const fragment of [
    "ShortScene_Camera",
    "resolution_x = 1080",
    "resolution_y = 1920",
    "Chào bạn, mình nói đây!",
    '"next":"thang"',
    "keyframe_insert",
    "Char_",
  ]) {
    assert.ok(script.includes(fragment), fragment);
  }
  const dir = mkdtempSync(join(tmpdir(), "shortscene-blender-"));
  const path = join(dir, "scene_blender.py");
  writeFileSync(path, script);
  execFileSync("python3", ["-m", "py_compile", path]);
});

test("phase 2 UI strings exist in both languages", () => {
  for (const key of ["voiceTitle", "modelTitle", "exportGodot", "exportBlender", "videoNoVoice"]) {
    assert.ok(STRINGS.vi[key], `vi ${key}`);
    assert.ok(STRINGS.en[key], `en ${key}`);
  }
  assert.deepEqual(Object.keys(STRINGS.en).sort(), Object.keys(STRINGS.vi).sort());
});
