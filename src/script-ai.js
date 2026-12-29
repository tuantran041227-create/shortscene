/**
 * Phase 3: script -> scene drafting.
 *
 * Three honest paths, none of which require an account:
 * 1. `parseScriptOffline` — a deterministic, rule-based parser that runs
 *    entirely in the browser. It is NOT an AI model; it splits dialogue
 *    and narration and picks effects from keywords.
 * 2. `buildAiPrompt` — a ready-to-paste prompt (with the scene schema)
 *    for any external AI chat (ChatGPT / Gemini / Claude / ...).
 * 3. An optional OpenAI-compatible API call with the user's own key.
 *    The key is only ever placed in the Authorization header of that
 *    one request: never in the scene, never in exports.
 *
 * Everything here is pure and testable in Node.
 */
import {
  ACTIONS,
  CAMERAS,
  LIGHTINGS,
  MOTIONS,
  THEMES,
  VFX,
  cloneScene,
  ensureBeatIds,
  validateScene,
} from "./scene.js";

export const SCRIPT_GENRES = ["rpg", "horror", "explainer", "pixel"];

const GENRE_DEFAULTS = {
  rpg: { theme: "night", title: "Nhiệm vụ mới", narrator: "Người dẫn chuyện" },
  horror: { theme: "dungeon", title: "Đừng mở cánh cửa đó", narrator: "Giọng thì thầm" },
  explainer: { theme: "sunset", title: "Giải thích trong 60 giây", narrator: "Người dẫn" },
  pixel: { theme: "village", title: "Truyện pixel", narrator: "Người kể" },
};

const CHARACTER_STYLES = [
  { emoji: "🧑", color: "#7c5cff" },
  { emoji: "🧙", color: "#f59e0b" },
  { emoji: "🦊", color: "#22c55e" },
  { emoji: "🤖", color: "#06b6d4" },
  { emoji: "👑", color: "#ec4899" },
  { emoji: "🦉", color: "#eab308" },
];

const SECRET_KEYS = new Set([
  "apikey",
  "api_key",
  "api-key",
  "authorization",
  "access_token",
  "accesstoken",
  "secret",
  "password",
  "token",
]);

export function slugifyId(value, fallback = "item") {
  const slug = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || fallback;
}

function uniqueId(base, used) {
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SECRET_KEYS.has(key.toLowerCase())) continue;
    out[key] = stripSecrets(entry);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Offline rule-based parser                                           */
/* ------------------------------------------------------------------ */

const DIALOGUE_LINE = /^([^:：\n]{1,32})[:：]\s*(.+)$/;
const QUOTED = /[“"«]([^”"»]{2,})[”"»]/;

function looksLikeSpeakerName(name) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 32) return false;
  if (/[.!?…]/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/);
  if (words.length > 4) return false;
  // A speaker label is a name, not a sentence: reject lowercase starts
  // unless it is a single short word (e.g. "mẹ: ...").
  const first = trimmed[0];
  return first === first.toUpperCase() || words.length === 1;
}

function splitSentences(text) {
  const parts = String(text)
    .split(/(?<=[.!?…])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts : [String(text).trim()].filter(Boolean);
}

function estimateDuration(text) {
  const words = String(text).trim().split(/\s+/).filter(Boolean).length;
  return Math.min(5, Math.max(1.8, 1.4 + words * 0.22));
}

/** Keyword -> staging. Vietnamese first, English second. */
function stagingFor(text, genre) {
  const lower = ` ${String(text).toLowerCase()} `;
  const has = (...words) => words.some((word) => lower.includes(word));
  const staging = { action: "idle", motion: "none", camera: "none", lighting: "none", vfx: "none" };

  if (has("mưa", "rain")) staging.vfx = "rain";
  else if (has("tuyết", "snow")) staging.vfx = "snow";
  else if (has("lửa", "cháy", "tia lửa", "fire", "spark")) staging.vfx = "sparks";
  else if (has("chớp", "sét", "lightning", "flash")) staging.vfx = "flash";

  if (has("đêm", "tối", "bóng tối", "night", "dark")) staging.lighting = genre === "horror" ? "dark" : "night";
  else if (has("hoàng hôn", "chiều tà", "sunset")) staging.lighting = "sunset";
  else if (has("sáng", "nắng", "morning", "sunny")) staging.lighting = "day";

  if (has("đánh", "tấn công", "chém", "đấm", "attack", "fight", "boss")) {
    staging.action = "attack";
    staging.camera = "shake";
    staging.motion = "shake";
  } else if (has("chạy", "trốn", "đuổi", "run", "escape", "flee")) {
    staging.action = "flee";
    staging.motion = "enter-right";
    staging.camera = "pan-right";
  } else if (has("chữa", "hồi phục", "cứu", "heal", "save")) {
    staging.action = "heal";
    staging.motion = "fade-in";
  } else if (has("sợ", "kinh", "ma ", "quỷ", "rùng", "scared", "ghost", "horror")) {
    staging.action = "shake";
    staging.motion = "shake";
    if (staging.lighting === "none") staging.lighting = "dark";
  } else if (has("vui", "cười", "thắng", "happy", "win", "yay")) {
    staging.action = "hop";
    staging.motion = "hop";
  } else if (has("cổng", "cửa", "mở ra", "bí mật", "gate", "door", "secret")) {
    staging.motion = "zoom-in";
    staging.camera = "zoom-in";
  } else if (has("đi vào", "xuất hiện", "bước vào", "enter", "appear")) {
    staging.motion = "enter-left";
  } else if (has("nhìn", "thấy", "phát hiện", "look", "see", "found")) {
    staging.camera = "zoom-in";
  }

  if (genre === "horror" && staging.lighting === "none") staging.lighting = "dark";
  return staging;
}

const BRANCH_COPY = {
  rpg: {
    question: "Cả đội phải chọn ngay: liều một phen hay chơi chắc?",
    a: { label: "Liều luôn", result: "Liều mà thắng! +20 điểm.", score: 20, hp: 0 },
    b: { label: "Chơi chắc", result: "An toàn nhưng chậm hơn một nhịp. +10 điểm.", score: 10, hp: 0 },
    branchA: "Không ngờ liều lại đúng. Đường phía trước mở toang!",
    branchB: "Chắc ăn vẫn tới nơi, chỉ là tim đập chậm hơn thôi.",
  },
  horror: {
    question: "Tiếng động lại vang lên. Mở ra xem hay quay đầu chạy?",
    a: { label: "Mở ra xem", result: "Bên trong trống rỗng… nhưng ấm một cách kỳ lạ. −10 HP.", score: 15, hp: -10 },
    b: { label: "Quay đầu chạy", result: "Thoát được, nhưng tiếng thì thầm đi theo suốt đường về.", score: 5, hp: 0 },
    branchA: "Không có gì cả. Vậy tiếng động vừa rồi là của ai?",
    branchB: "Đừng quay lại. Đừng bao giờ quay lại.",
  },
  explainer: {
    question: "Bạn sẽ chọn cách nào để nhớ lâu hơn?",
    a: { label: "Hiểu bản chất", result: "Hiểu rồi thì không quên. +20 điểm.", score: 20, hp: 0 },
    b: { label: "Học thuộc lòng", result: "Nhớ nhanh, quên cũng nhanh. +5 điểm.", score: 5, hp: 0 },
    branchA: "Đúng vậy: hiểu một lần, dùng cả đời.",
    branchB: "Thuộc lòng chỉ cứu được bài kiểm tra ngày mai thôi.",
  },
  pixel: {
    question: "Nhân vật chính phải chọn một con đường. Bạn chọn phe nào?",
    a: { label: "Đi đường tắt", result: "Đường tắt đầy bất ngờ! +20 điểm.", score: 20, hp: -5 },
    b: { label: "Đi đường chính", result: "Đường chính yên bình. +10 điểm.", score: 10, hp: 0 },
    branchA: "Đường tắt hóa ra lại là đường đẹp nhất làng!",
    branchB: "Đi chậm mà chắc, cảnh hai bên đường cũng đẹp lắm.",
  },
};

/**
 * Deterministic offline drafting. Rule-based, not an AI model.
 * options: { genre, targetSeconds, branching, title }
 */
export function parseScriptOffline(script, options = {}) {
  const genre = SCRIPT_GENRES.includes(options.genre) ? options.genre : "pixel";
  const defaults = GENRE_DEFAULTS[genre];
  const branching = options.branching !== false;
  const targetSeconds = Math.min(180, Math.max(10, Number(options.targetSeconds) || 45));

  const rawLines = String(script || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!rawLines.length) {
    throw new Error("Kịch bản đang trống. Hãy dán vài dòng thoại hoặc ý tưởng trước nhé. / The script is empty.");
  }

  let title = String(options.title || "").trim();
  const lines = [];
  for (const line of rawLines) {
    const heading = line.match(/^#+\s*(.+)$/) || line.match(/^(?:tiêu đề|title)\s*[:：]\s*(.+)$/i);
    if (heading && !title) {
      title = heading[1].trim().slice(0, 80);
      continue;
    }
    lines.push(line.replace(/^[-*•]\s*/, ""));
  }
  if (!title) title = defaults.title;

  const characters = [];
  const characterByKey = new Map();
  const usedCharacterIds = new Set();
  const ensureCharacter = (name) => {
    const key = name.trim().toLowerCase();
    if (characterByKey.has(key)) return characterByKey.get(key);
    const style = CHARACTER_STYLES[characters.length % CHARACTER_STYLES.length];
    const character = {
      id: uniqueId(slugifyId(name, `nhan-vat-${characters.length + 1}`), usedCharacterIds),
      name: name.trim().slice(0, 24),
      emoji: style.emoji,
      color: style.color,
      side: characters.length % 2 === 0 ? "left" : "right",
    };
    characters.push(character);
    characterByKey.set(key, character);
    return character;
  };

  const drafts = []; // { speakerName|null, text, narration }
  let lastSpeaker = null;
  for (const line of lines) {
    const dialogue = line.match(DIALOGUE_LINE);
    if (dialogue && looksLikeSpeakerName(dialogue[1])) {
      const name = dialogue[1].trim().replace(/\s+(nói|hỏi|kêu|thì thầm|said|asked)$/i, "");
      lastSpeaker = name;
      for (const sentence of splitSentences(dialogue[2])) {
        drafts.push({ speakerName: name, text: sentence.replace(/^[“"«]\s*|\s*[”"»]$/g, ""), narration: false });
      }
      continue;
    }
    const quoted = line.match(QUOTED);
    if (quoted) {
      const before = line.slice(0, quoted.index).trim();
      const nameMatch = before.match(/([\p{L}][\p{L}\s]{0,24}?)\s*(?:nói|hỏi|kêu|thì thầm|said|asked)?\s*[:：]?\s*$/u);
      const name = nameMatch && looksLikeSpeakerName(nameMatch[1]) ? nameMatch[1].trim() : lastSpeaker;
      if (name) lastSpeaker = name;
      drafts.push({ speakerName: name, text: quoted[1].trim(), narration: !name });
      const after = line.slice(quoted.index + quoted[0].length).trim();
      if (after) drafts.push({ speakerName: null, text: after, narration: true });
      continue;
    }
    for (const sentence of splitSentences(line)) {
      drafts.push({ speakerName: null, text: sentence, narration: true });
    }
  }

  if (!drafts.length) {
    throw new Error("Chưa đọc được dòng nào từ kịch bản. / No lines could be parsed from the script.");
  }

  const beats = drafts.map((draft, index) => {
    const speaker = draft.speakerName
      ? ensureCharacter(draft.speakerName)
      : ensureCharacter(defaults.narrator);
    const staging = stagingFor(draft.text, genre);
    return {
      id: `beat-${index + 1}`,
      speaker: speaker.id,
      text: draft.text.slice(0, 220),
      ...(draft.narration ? { caption: draft.text.slice(0, 220) } : {}),
      ...staging,
      motionDuration: 1.2,
      duration: estimateDuration(draft.text),
    };
  });

  if (branching) {
    const copy = BRANCH_COPY[genre];
    const speakerId = beats[beats.length - 1].speaker;
    if (beats.length >= 3) {
      // Choice on the penultimate beat; branches converge on the last
      // beat, which becomes the ending.
      const ending = beats[beats.length - 1];
      ending.id = "ending";
      const choiceBeat = beats[beats.length - 2];
      choiceBeat.text = `${choiceBeat.text} ${copy.question}`.slice(0, 220);
      choiceBeat.choices = [
        { ...copy.a, next: "branch-a" },
        { ...copy.b, next: "branch-b" },
      ];
      const branchBeats = [
        { id: "branch-a", speaker: speakerId, text: copy.branchA, ...stagingFor(copy.branchA, genre), motionDuration: 1.2, duration: 2.4, next: "ending" },
        { id: "branch-b", speaker: speakerId, text: copy.branchB, ...stagingFor(copy.branchB, genre), motionDuration: 1.2, duration: 2.4, next: "ending" },
      ];
      beats.splice(beats.length - 1, 0, ...branchBeats);
    } else {
      beats.push(
        {
          id: "choice",
          speaker: speakerId,
          text: copy.question,
          ...stagingFor(copy.question, genre),
          motionDuration: 1.2,
          duration: 3,
          choices: [
            { ...copy.a, next: "branch-a" },
            { ...copy.b, next: "branch-b" },
          ],
        },
        { id: "branch-a", speaker: speakerId, text: copy.branchA, ...stagingFor(copy.branchA, genre), motionDuration: 1.2, duration: 2.4, next: "ending" },
        { id: "branch-b", speaker: speakerId, text: copy.branchB, ...stagingFor(copy.branchB, genre), motionDuration: 1.2, duration: 2.4, next: "ending" },
        {
          id: "ending",
          speaker: speakerId,
          text: genre === "explainer" ? "Đó là toàn bộ câu chuyện. Bạn chọn phe nào?" : "Hết tập này. Bạn chọn phe nào?",
          action: "hop",
          motion: "fade-in",
          camera: "zoom-out",
          lighting: "none",
          vfx: "none",
          motionDuration: 1.2,
          duration: 2.6,
        }
      );
    }
  }

  // Scale durations toward the target length (branches count once,
  // since a viewer only walks one path).
  const pathBeats = beats.filter((beat) => beat.id !== "branch-b");
  const current = pathBeats.reduce((sum, beat) => sum + beat.duration, 0);
  if (current > 0) {
    const factor = Math.min(1.8, Math.max(0.55, targetSeconds / current));
    for (const beat of beats) {
      beat.duration = Math.round(Math.min(8, Math.max(1.2, beat.duration * factor)) * 10) / 10;
    }
  }

  const lowerScript = String(script).toLowerCase();
  let theme = defaults.theme;
  if (lowerScript.includes("hầm") || lowerScript.includes("dungeon")) theme = "dungeon";
  else if (lowerScript.includes("vũ trụ") || lowerScript.includes("không gian") || lowerScript.includes("space")) theme = "space";
  else if (lowerScript.includes("hoàng hôn") || lowerScript.includes("sunset")) theme = "sunset";
  else if (lowerScript.includes("làng") || lowerScript.includes("quê") || lowerScript.includes("village")) theme = "village";
  else if (lowerScript.includes("đêm") || lowerScript.includes("trăng") || lowerScript.includes("night")) theme = "night";

  const scene = ensureBeatIds({ title, theme, characters, beats });
  const errors = validateScene(scene);
  if (errors.length) {
    throw new Error(`Không dựng được cảnh hợp lệ: ${errors.join(" ")}`);
  }
  return scene;
}

/* ------------------------------------------------------------------ */
/* Prompt for an external AI chat                                      */
/* ------------------------------------------------------------------ */

export function sceneSchemaDescription() {
  return [
    "{",
    '  "title": "string (<= 80 chars)",',
    `  "theme": one of ${JSON.stringify(THEMES)},`,
    '  "characters": [ { "id": "kebab-case-id", "name": "string", "emoji": "one emoji", "color": "#rrggbb", "side": "left" | "right" } ],',
    '  "beats": [ {',
    '    "id": "kebab-case-id",',
    '    "speaker": "a character id",',
    '    "text": "dialogue line (<= 220 chars)",',
    '    "caption": "optional subtitle",',
    `    "action": one of ${JSON.stringify(ACTIONS)},`,
    `    "motion": one of ${JSON.stringify(MOTIONS)},`,
    `    "camera": one of ${JSON.stringify(CAMERAS)},`,
    `    "lighting": one of ${JSON.stringify(LIGHTINGS)},`,
    `    "vfx": one of ${JSON.stringify(VFX)},`,
    '    "duration": seconds (number, 1.5-5),',
    '    "next": "optional beat id to jump to, or null to end",',
    '    "choices": [ { "label": "string", "result": "string", "score": number, "hp": number, "next": "beat id" } ]  // optional, at least 2',
    "  } ]",
    "}",
  ].join("\n");
}

export function buildAiPrompt(script, options = {}) {
  const genre = SCRIPT_GENRES.includes(options.genre) ? options.genre : "pixel";
  const targetSeconds = Math.min(180, Math.max(10, Number(options.targetSeconds) || 45));
  const branching = options.branching !== false;
  const genreLabel = {
    rpg: "RPG adventure cutscene",
    horror: "horror choice story",
    explainer: "short explainer video",
    pixel: "pixel story short",
  }[genre];
  return [
    "You are a scene designer for ShortScene, a free browser studio that turns one JSON scene into a playable mini-game cutscene and a vertical short video.",
    "",
    `Task: turn the script/idea below into ONE ShortScene scene JSON. Genre: ${genreLabel}. Target length: about ${targetSeconds} seconds total (sum of beat durations along one path).`,
    branching
      ? "Include exactly one choice beat with 2 choices. Each choice must branch with \"next\" to a different beat, and both branches must converge with \"next\" on one shared ending beat."
      : "Do not include choices; keep it a linear scene.",
    "",
    "Rules:",
    "- Reply with ONLY the JSON object. No markdown fences, no explanation.",
    "- Keep the dialogue language of the script (Vietnamese stays Vietnamese).",
    "- 2-4 characters, 6-14 beats. Every beat id unique kebab-case. Every speaker must be a declared character id.",
    "- Pick action/motion/camera/lighting/vfx that fit each line (rain, night, attack, flee, zoom-in on reveals...).",
    "- First beat is a strong hook in the first 3 seconds. Last beat is a clear ending with a pick-a-side question when choices exist.",
    "- Do not invent image URLs, data URLs or API keys. Text only.",
    "",
    "Scene schema:",
    sceneSchemaDescription(),
    "",
    "Script / idea:",
    '"""',
    String(script || "").trim(),
    '"""',
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Extract + normalize AI JSON                                         */
/* ------------------------------------------------------------------ */

export function extractJson(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("Chưa có JSON nào để nhập. / No JSON provided.");
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const start = candidate.indexOf("{");
  if (start < 0) {
    throw new Error("Không tìm thấy object JSON nào trong đoạn dán. Hãy dán nguyên JSON AI trả về. / No JSON object found.");
  }
  // Walk to the matching closing brace, respecting strings/escapes,
  // so trailing prose after the JSON does not break parsing.
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < candidate.length; index += 1) {
    const char = candidate[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(candidate.slice(start, index + 1));
        } catch (error) {
          throw new Error(`JSON bị hỏng, không đọc được (${error.message}). Hãy nhờ AI gửi lại JSON nguyên vẹn. / Broken JSON.`);
        }
      }
    }
  }
  throw new Error("JSON bị cắt cụt (thiếu dấu đóng). Hãy dán lại đầy đủ hoặc nhờ AI gửi lại. / Truncated JSON.");
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/**
 * Repair the mistakes AI models commonly make, safely:
 * missing/duplicate ids, undeclared speakers, invalid enums,
 * broken `next` targets, single choices, missing durations.
 * Returns { scene, fixes, errors }; scene is null when unrecoverable.
 * Secret-looking keys are stripped so a pasted key can never ride
 * into the scene or any export.
 */
export function normalizeAiScene(rawInput, options = {}) {
  const fixes = [];
  let raw = stripSecrets(rawInput);
  if (raw && typeof raw === "object" && raw.scene && typeof raw.scene === "object" && !raw.beats) {
    raw = raw.scene;
    fixes.push("Đã bóc lớp bọc { scene: ... }.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { scene: null, fixes, errors: ["JSON phải là một object cảnh (có title, characters, beats)."] };
  }
  const rawBeats = Array.isArray(raw.beats) ? raw.beats : [];
  if (!rawBeats.length) {
    return { scene: null, fixes, errors: ["Cảnh không có beat nào (thiếu mảng beats). Hãy nhờ AI gửi lại đầy đủ."] };
  }

  const genre = SCRIPT_GENRES.includes(options.genre) ? options.genre : "pixel";
  const title = String(raw.title || "").trim().slice(0, 80) || GENRE_DEFAULTS[genre].title;
  if (!raw.title) fixes.push("Thiếu tiêu đề, đã đặt tiêu đề mặc định.");
  let theme = raw.theme;
  if (!THEMES.includes(theme)) {
    theme = GENRE_DEFAULTS[genre].theme;
    fixes.push(`Theme không hợp lệ, đã đổi thành "${theme}".`);
  }

  const characters = [];
  const usedCharacterIds = new Set();
  const characterByKey = new Map();
  const addCharacter = (name, source = {}) => {
    const style = CHARACTER_STYLES[characters.length % CHARACTER_STYLES.length];
    const wantedId = slugifyId(source.id || name, `nhan-vat-${characters.length + 1}`);
    const id = uniqueId(wantedId, usedCharacterIds);
    if (source.id && id !== source.id) fixes.push(`Mã nhân vật "${source.id}" bị trùng/không hợp lệ, đã đổi thành "${id}".`);
    const character = {
      id,
      name: String(name || id).trim().slice(0, 24) || id,
      emoji: typeof source.emoji === "string" && source.emoji.trim() ? source.emoji.trim().slice(0, 4) : style.emoji,
      color: /^#[0-9a-f]{6}$/i.test(String(source.color || "")) ? source.color : style.color,
      side: source.side === "right" || source.side === "left" ? source.side : characters.length % 2 === 0 ? "left" : "right",
    };
    characters.push(character);
    characterByKey.set(id.toLowerCase(), character);
    characterByKey.set(character.name.toLowerCase(), character);
    characterByKey.set(slugifyId(character.name), character);
    return character;
  };
  for (const entry of Array.isArray(raw.characters) ? raw.characters : []) {
    if (entry && typeof entry === "object") addCharacter(entry.name || entry.id, entry);
  }
  const resolveSpeaker = (speaker) => {
    const key = String(speaker || "").trim().toLowerCase();
    const found = characterByKey.get(key) || characterByKey.get(slugifyId(speaker));
    if (found) return found;
    const name = String(speaker || "").trim();
    const created = addCharacter(name || GENRE_DEFAULTS[genre].narrator);
    fixes.push(`Người nói "${name || "(trống)"}" chưa khai báo, đã tự thêm nhân vật "${created.name}".`);
    return created;
  };

  const usedBeatIds = new Set();
  const beats = rawBeats.map((entry, index) => {
    const beat = entry && typeof entry === "object" ? entry : {};
    const text = String(beat.text || beat.dialogue || beat.line || beat.caption || "").trim().slice(0, 220);
    const wantedId = slugifyId(beat.id || `beat-${index + 1}`, `beat-${index + 1}`);
    const id = uniqueId(wantedId, usedBeatIds);
    if (!beat.id) fixes.push(`Beat ${index + 1} thiếu id, đã cấp "${id}".`);
    else if (id !== beat.id) fixes.push(`Beat id "${beat.id}" bị trùng/không hợp lệ, đã đổi thành "${id}".`);
    const enumOr = (value, allowed, fallback, label) => {
      if (value === undefined || value === null) return fallback;
      if (allowed.includes(value)) return value;
      fixes.push(`Beat ${index + 1}: ${label} "${value}" không hợp lệ, đã đổi thành "${fallback}".`);
      return fallback;
    };
    return {
      id,
      speaker: resolveSpeaker(beat.speaker).id,
      text: text || "…",
      ...(typeof beat.caption === "string" && beat.caption.trim() ? { caption: beat.caption.trim().slice(0, 220) } : {}),
      action: enumOr(beat.action, ACTIONS, "idle", "action"),
      motion: enumOr(beat.motion, MOTIONS, "none", "motion"),
      camera: enumOr(beat.camera, CAMERAS, "none", "camera"),
      lighting: enumOr(beat.lighting, LIGHTINGS, "none", "lighting"),
      vfx: enumOr(beat.vfx, VFX, "none", "vfx"),
      motionDuration: clampNumber(beat.motionDuration, 0.1, 30, 1.2),
      duration: clampNumber(beat.duration, 0.8, 12, estimateDuration(text)),
      _rawNext: beat.next,
      _rawChoices: beat.choices,
    };
  });

  const beatIds = new Set(beats.map((beat) => beat.id));
  const resolveNext = (next, ownerLabel) => {
    if (next === undefined) return undefined;
    if (next === null) return null;
    if (typeof next === "number" && beats[next]) {
      fixes.push(`${ownerLabel}: next dạng số đã đổi thành "${beats[next].id}".`);
      return beats[next].id;
    }
    const target = slugifyId(next, "");
    if (beatIds.has(next)) return next;
    if (target && beatIds.has(target)) {
      fixes.push(`${ownerLabel}: next "${next}" đã sửa thành "${target}".`);
      return target;
    }
    fixes.push(`${ownerLabel}: next "${next}" trỏ tới beat không tồn tại, đã bỏ để đi tiếp theo thứ tự.`);
    return undefined;
  };

  beats.forEach((beat, index) => {
    const next = resolveNext(beat._rawNext, `Beat ${index + 1}`);
    if (next !== undefined && next !== beat.id) beat.next = next;
    else if (next === beat.id) fixes.push(`Beat ${index + 1}: next trỏ vào chính nó, đã bỏ.`);
    delete beat._rawNext;

    if (Array.isArray(beat._rawChoices) && beat._rawChoices.length) {
      const choices = beat._rawChoices
        .filter((choice) => choice && typeof choice === "object")
        .map((choice, choiceIndex) => {
          const resolved = resolveNext(choice.next, `Beat ${index + 1} lựa chọn ${choiceIndex + 1}`);
          return {
            label: String(choice.label || `Lựa chọn ${choiceIndex + 1}`).trim().slice(0, 80),
            result: String(choice.result || "Chuyện gì đó xảy ra.").trim().slice(0, 220),
            score: clampNumber(choice.score, -100, 100, 0),
            hp: clampNumber(choice.hp, -100, 100, 0),
            ...(resolved !== undefined ? { next: resolved } : {}),
          };
        });
      if (choices.length === 1) {
        choices.push({ label: "Đi đường khác", result: "Một lối đi khác, một kết quả khác.", score: 5, hp: 0 });
        fixes.push(`Beat ${index + 1} chỉ có 1 lựa chọn, đã thêm lựa chọn thứ hai.`);
      }
      if (choices.length >= 2) beat.choices = choices;
    }
    delete beat._rawChoices;
  });

  if (!characters.length) {
    return { scene: null, fixes, errors: ["Cảnh không có nhân vật nào dùng được."] };
  }
  const scene = ensureBeatIds({ title, theme, characters, beats });
  const errors = validateScene(scene);
  if (errors.length) return { scene: null, fixes, errors };
  return { scene, fixes, errors: [] };
}

export function summarizeScene(scene) {
  const beats = scene?.beats || [];
  return {
    title: scene?.title || "",
    characters: (scene?.characters || []).length,
    beats: beats.length,
    choices: beats.reduce((sum, beat) => sum + (beat.choices?.length || 0), 0),
    seconds: Math.round(beats.reduce((sum, beat) => sum + Number(beat.duration || 0), 0)),
  };
}

/** Small undo stack for "apply generated scene" (keeps deep copies). */
export function createUndoStack(limit = 10) {
  const stack = [];
  return {
    push(scene) {
      stack.push(cloneScene(scene));
      while (stack.length > limit) stack.shift();
    },
    undo() {
      return stack.length ? stack.pop() : null;
    },
    canUndo() {
      return stack.length > 0;
    },
    clear() {
      stack.length = 0;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Optional OpenAI-compatible API (user's own key)                     */
/* ------------------------------------------------------------------ */

export function buildApiRequest({ baseUrl, model, apiKey, prompt } = {}) {
  const base = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!base) throw new Error("Chưa nhập Base URL của API. / Missing API base URL.");
  if (!/^https?:\/\//i.test(base)) throw new Error("Base URL phải bắt đầu bằng https:// (hoặc http:// cho máy local).");
  const url = /\/chat\/completions$/i.test(base)
    ? base
    : /\/v1$/i.test(base)
      ? `${base}/chat/completions`
      : `${base}/v1/chat/completions`;
  const body = {
    model: String(model || "").trim() || "gpt-4o-mini",
    messages: [
      { role: "system", content: "You output only valid JSON scene objects for ShortScene." },
      { role: "user", content: String(prompt || "") },
    ],
    temperature: 0.7,
  };
  return {
    url,
    options: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(body),
    },
  };
}

export function parseApiResponse(data) {
  const content =
    data?.choices?.[0]?.message?.content ??
    data?.choices?.[0]?.text ??
    data?.output_text ??
    "";
  if (!String(content).trim()) {
    throw new Error("API trả về rỗng, không có nội dung cảnh. Hãy thử lại hoặc đổi model.");
  }
  return String(content);
}

export function describeApiError(status, detail = "") {
  const suffix = detail ? ` (${String(detail).slice(0, 160)})` : "";
  if (status === 401 || status === 403) return `API từ chối key (lỗi ${status}). Kiểm tra lại API key và quyền của key.${suffix}`;
  if (status === 404) return `Không tìm thấy endpoint/model (lỗi 404). Kiểm tra Base URL và tên model.${suffix}`;
  if (status === 429) return `API báo hết quota hoặc gọi quá nhanh (lỗi 429). Chờ một lúc hoặc kiểm tra số dư/quota của key.${suffix}`;
  if (status >= 500) return `Máy chủ API đang lỗi (${status}). Thử lại sau ít phút.${suffix}`;
  if (status) return `API trả lỗi ${status}.${suffix}`;
  return "Không gọi được API. Có thể do mạng, CORS (API không cho trình duyệt gọi trực tiếp) hoặc Base URL sai. Bạn vẫn dùng được đường dán prompt sang ChatGPT/Gemini/Claude.";
}
