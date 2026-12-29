import assert from "node:assert/strict";
import test from "node:test";
import { validateScene } from "../src/scene.js";
import {
  buildAiPrompt,
  buildApiRequest,
  createUndoStack,
  describeApiError,
  extractJson,
  normalizeAiScene,
  parseApiResponse,
  parseScriptOffline,
  summarizeScene,
} from "../src/script-ai.js";
import { STRINGS } from "../src/i18n.js";

const SCRIPT = `# Cổng trăng
Mira: Cổng trăng chỉ mở mười giây thôi!
Bram: Vậy chạy nhanh lên, đừng đọc diễn văn nữa.
Trời bắt đầu mưa, bóng tối phủ xuống cây cầu.
Mira: Có bóng đen chắn cầu. Chúng ta làm gì đây?`;

test("offline parser builds characters and beats from Vietnamese dialogue", () => {
  const scene = parseScriptOffline(SCRIPT, { genre: "rpg", targetSeconds: 30, branching: false });
  assert.deepEqual(validateScene(scene), []);
  assert.equal(scene.title, "Cổng trăng");
  const names = scene.characters.map((character) => character.name);
  assert.ok(names.includes("Mira"));
  assert.ok(names.includes("Bram"));
  assert.equal(scene.beats[0].speaker, "mira");
  assert.equal(scene.beats[1].speaker, "bram");
  assert.equal(scene.beats[1].action, "flee");
  const rainBeat = scene.beats.find((beat) => beat.vfx === "rain");
  assert.ok(rainBeat, "rain keyword should set rain VFX");
  assert.equal(rainBeat.lighting, "night");
});

test("offline parser understands quoted dialogue", () => {
  const scene = parseScriptOffline('Lan nói: "Đừng mở tủ số bốn."\nGiọng lạ: "Nhưng tên cậu khắc ở mặt trong mà."', {
    genre: "horror",
    branching: false,
  });
  assert.deepEqual(validateScene(scene), []);
  assert.ok(scene.characters.some((character) => character.name === "Lan"));
  assert.ok(scene.beats.some((beat) => beat.text.includes("Đừng mở tủ")));
  assert.equal(scene.theme, "dungeon");
});

test("offline branching adds choices that converge on an ending", () => {
  const scene = parseScriptOffline(SCRIPT, { genre: "rpg", targetSeconds: 45, branching: true });
  assert.deepEqual(validateScene(scene), []);
  const summary = summarizeScene(scene);
  assert.equal(summary.choices, 2);
  const choiceBeat = scene.beats.find((beat) => beat.choices);
  assert.ok(choiceBeat);
  const targets = choiceBeat.choices.map((choice) => choice.next);
  assert.deepEqual(targets.sort(), ["branch-a", "branch-b"]);
  for (const branchId of targets) {
    const branch = scene.beats.find((beat) => beat.id === branchId);
    assert.equal(branch.next, "ending");
  }
  assert.ok(scene.beats.some((beat) => beat.id === "ending"));
});

test("offline parser rejects an empty script with a clear error", () => {
  assert.throws(() => parseScriptOffline("   "), /trống|empty/i);
});

test("AI prompt contains the schema, genre, duration and the script", () => {
  const prompt = buildAiPrompt(SCRIPT, { genre: "horror", targetSeconds: 60, branching: true });
  assert.match(prompt, /horror choice story/);
  assert.match(prompt, /60 seconds/);
  assert.match(prompt, /"characters"/);
  assert.match(prompt, /"choices"/);
  assert.match(prompt, /Cổng trăng chỉ mở/);
  assert.match(prompt, /ONLY the JSON/);
});

test("extractJson unwraps code fences and trailing prose", () => {
  const parsed = extractJson('Đây là cảnh của bạn:\n```json\n{"title":"X","beats":[]}\n```\nHy vọng bạn thích!');
  assert.equal(parsed.title, "X");
  const bare = extractJson('{"title":"Y"} cảm ơn nhé');
  assert.equal(bare.title, "Y");
});

test("extractJson reports broken or truncated JSON clearly", () => {
  assert.throws(() => extractJson("không có json"), /Không tìm thấy|No JSON/);
  assert.throws(() => extractJson('{"title": "X",'), /cắt cụt|Truncated/);
  assert.throws(() => extractJson('{"title": }'), /hỏng|Broken/);
});

test("normalize repairs speaker, ids, enums and broken next targets", () => {
  const { scene, fixes, errors } = normalizeAiScene({
    title: "Cảnh AI",
    theme: "không-có",
    characters: [{ name: "An" }],
    beats: [
      { speaker: "Bình", text: "Chào An!", action: "bay", next: "không-tồn-tại", choices: [{ label: "Đi", result: "Tới nơi", next: "ket" }] },
      { id: "ket", speaker: "An", text: "Tới rồi.", duration: 99 },
      { id: "ket", speaker: "An", text: "Trùng id nè." },
    ],
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(validateScene(scene), []);
  assert.ok(scene.characters.some((character) => character.name === "Bình"));
  assert.equal(scene.beats[0].action, "idle");
  assert.equal(scene.beats[0].next, undefined);
  assert.equal(scene.beats[0].choices.length, 2);
  assert.equal(scene.beats[0].choices[0].next, "ket");
  assert.ok(scene.beats[1].duration <= 12);
  assert.notEqual(scene.beats[1].id, scene.beats[2].id);
  assert.ok(fixes.length >= 4);
});

test("normalize strips secret keys so they can never enter the scene", () => {
  const { scene, errors } = normalizeAiScene({
    title: "X",
    theme: "village",
    apiKey: "sk-secret-should-not-survive",
    characters: [{ id: "a", name: "A", token: "abc" }],
    beats: [{ id: "b1", speaker: "a", text: "Hi", authorization: "Bearer xyz" }],
  });
  assert.deepEqual(errors, []);
  const serialized = JSON.stringify(scene);
  assert.ok(!serialized.includes("sk-secret-should-not-survive"));
  assert.ok(!serialized.includes("Bearer xyz"));
});

test("normalize reports unrecoverable scenes instead of guessing", () => {
  const noBeats = normalizeAiScene({ title: "X", characters: [], beats: [] });
  assert.equal(noBeats.scene, null);
  assert.ok(noBeats.errors.length);
  const notObject = normalizeAiScene([1, 2, 3]);
  assert.equal(notObject.scene, null);
});

test("undo stack restores deep copies in LIFO order", () => {
  const stack = createUndoStack(2);
  const first = { title: "Một", beats: [{ text: "a" }] };
  stack.push(first);
  first.beats[0].text = "đã sửa";
  stack.push({ title: "Hai", beats: [] });
  assert.equal(stack.canUndo(), true);
  assert.equal(stack.undo().title, "Hai");
  const restored = stack.undo();
  assert.equal(restored.title, "Một");
  assert.equal(restored.beats[0].text, "a");
  assert.equal(stack.undo(), null);
});

test("API request builder keeps the key only in the Authorization header", () => {
  const { url, options } = buildApiRequest({
    baseUrl: "https://api.example.com/v1/",
    model: "model-x",
    apiKey: "sk-test-key",
    prompt: "Dựng cảnh giúp tôi",
  });
  assert.equal(url, "https://api.example.com/v1/chat/completions");
  assert.equal(options.headers.Authorization, "Bearer sk-test-key");
  assert.ok(!options.body.includes("sk-test-key"));
  const body = JSON.parse(options.body);
  assert.equal(body.model, "model-x");
  assert.match(body.messages[1].content, /Dựng cảnh/);

  const bare = buildApiRequest({ baseUrl: "https://api.example.com", model: "", apiKey: "", prompt: "x" });
  assert.equal(bare.url, "https://api.example.com/v1/chat/completions");
  assert.equal(bare.options.headers.Authorization, undefined);
  assert.throws(() => buildApiRequest({ baseUrl: "", prompt: "x" }), /Base URL/);
});

test("API response parsing and friendly errors", () => {
  assert.equal(
    parseApiResponse({ choices: [{ message: { content: '{"title":"X"}' } }] }),
    '{"title":"X"}'
  );
  assert.throws(() => parseApiResponse({ choices: [] }), /rỗng/);
  assert.match(describeApiError(401), /key/i);
  assert.match(describeApiError(429), /quota/i);
  assert.match(describeApiError(404), /model/i);
  assert.match(describeApiError(0), /CORS/);
});

test("phase 3 UI strings exist in both languages", () => {
  for (const key of ["aiTitle", "aiOffline", "aiPrompt", "aiPreview", "aiApply", "aiUndo", "aiApiCall", "aiApiHint"]) {
    assert.ok(STRINGS.vi[key], `missing vi ${key}`);
    assert.ok(STRINGS.en[key], `missing en ${key}`);
  }
  assert.deepEqual(Object.keys(STRINGS.vi).sort(), Object.keys(STRINGS.en).sort());
});
