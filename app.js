/**
 * ShortScene studio: scene editor + playback wiring.
 * Drawing lives in src/render.js and exporters in src/export.js, so
 * the preview, the WebM recording and the standalone HTML game all
 * render through the same code.
 */
import {
  ACTIONS,
  CAMERAS,
  LIGHTINGS,
  MAX_ASSET_DATA_URL_LENGTH,
  MOTIONS,
  VFX,
  applyChoice,
  beatAtTime,
  beatStartTime,
  cloneScene,
  ensureBeatIds,
  nextBeatIndex,
  sceneDuration,
  validateScene,
} from "./src/scene.js";
import { choiceButtonRects, drawScene, preloadSceneAssets } from "./src/render.js";
import { translate } from "./src/i18n.js";
import {
  beatSpeechText,
  mouthOpenAmount,
  normalizeVoiceSettings,
  speakText,
  stopSpeaking,
} from "./src/voice.js";
import { createModelPreview, planModelStorage } from "./src/model3d.js";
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
} from "./src/script-ai.js";
import { buildBlenderScript, buildGodotZip } from "./src/engine-export.js";
import {
  downloadBlob,
  downloadBytes,
  exportPosterPng,
  exportSceneJson,
  exportSpriteSheet,
  exportStandaloneHtml,
  recordCanvasVideo,
  slugify,
  VIDEO_EXPORT,
  videoFormatSupport,
} from "./src/export.js";

const TEMPLATES = {
  rpg: {
    title: "The Moon Gate",
    theme: "night",
    characters: [
      { id: "mira", name: "Mira", emoji: "🧙", color: "#8b5cf6", side: "left" },
      { id: "bram", name: "Bram", emoji: "🛡️", color: "#f59e0b", side: "right" },
    ],
    beats: [
      { id: "gate", speaker: "mira", text: "The moon gate opens for exactly ten seconds.", action: "hop", duration: 2.4 },
      { id: "run", speaker: "bram", text: "Then we run. No heroic speeches this time.", action: "shake", duration: 2.4 },
      {
        id: "shadow",
        speaker: "mira",
        text: "A shadow blocks the bridge. What do we do?",
        action: "idle",
        duration: 3,
        choices: [
          { label: "Cast Moonlight", result: "The shadow melts into fireflies. +20 score.", score: 20, hp: 0, next: "fireflies" },
          { label: "Charge through", result: "You cross, but the shadow bites your shield. −15 HP, +10 score.", score: 10, hp: -15, next: "bite" },
        ],
      },
      { id: "fireflies", speaker: "bram", text: "Fireflies! The bridge is lighting itself for us.", action: "heal", duration: 2.4, next: "ending" },
      { id: "bite", speaker: "bram", text: "My shield has teeth marks. Worth it.", action: "shake", duration: 2.4, next: "ending" },
      { id: "ending", speaker: "bram", text: "We made it. Roll credits before something else wakes up.", action: "heal", duration: 2.6 },
    ],
  },
  horror: {
    title: "Do Not Open Locker 4",
    theme: "dungeon",
    characters: [
      { id: "lan", name: "Lan", emoji: "🔦", color: "#22c55e", side: "left" },
      { id: "voice", name: "Voice", emoji: "👁️", color: "#ef4444", side: "right" },
    ],
    beats: [
      { id: "voice", speaker: "voice", text: "Lan… I am still inside locker four.", action: "shake", duration: 2.5 },
      { id: "denial", speaker: "lan", text: "That is impossible. We graduated ten years ago.", action: "hop", duration: 2.5 },
      {
        id: "carved",
        speaker: "voice",
        text: "Then why is your name carved on the inside?",
        action: "attack",
        duration: 3,
        choices: [
          { label: "Open it", result: "Inside is only your old uniform, still warm.", score: 15, hp: -10 },
          { label: "Run", result: "You escape, but every locker starts whispering.", score: 5, hp: 0 },
        ],
      },
    ],
  },
  explainer: {
    title: "Why Your Video Feels Slow",
    theme: "sunset",
    characters: [
      { id: "creator", name: "Creator", emoji: "🎬", color: "#06b6d4", side: "left" },
      { id: "viewer", name: "Viewer", emoji: "📱", color: "#ec4899", side: "right" },
    ],
    beats: [
      { id: "lost", speaker: "viewer", text: "I still do not know what this video is about.", action: "shake", duration: 2.4 },
      { id: "hook", speaker: "creator", text: "Then the hook failed. Show the result first.", action: "hop", duration: 2.4 },
      {
        id: "opening",
        speaker: "creator",
        text: "Which opening would you keep watching?",
        action: "idle",
        duration: 3,
        choices: [
          { label: "Result first", result: "Clear promise in three seconds. +20 score.", score: 20, hp: 0 },
          { label: "Long intro", result: "The viewer leaves before the payoff.", score: 0, hp: -10 },
        ],
      },
    ],
  },
};

const $ = (selector) => document.querySelector(selector);
const canvas = $("#stage");
const ctx = canvas.getContext("2d");

let scene = loadScene();
let beatIndex = 0;
let beatElapsed = 0;
let animationTime = 0;
let playing = false;
let ended = false;
let waitingForChoice = false;
let answeredThisVisit = false;
let resultOverlay = null;
let lang = localStorage.getItem("shortscene-lang") === "en" ? "en" : "vi";
const t = (key) => translate(lang, key);
let gameState = { hp: 100, score: 0, result: t("choicesHint") };
let lastFrame = performance.now();
let recording = null;
let visitCounter = 0;
let spokenVisit = -1;
const sessionModelUrls = new Map();
let modelPreview = null;
let modelPreviewCharacter = -1;
let pendingAiScene = null;
const aiUndoStack = createUndoStack(10);

function loadScene() {
  try {
    const saved = JSON.parse(localStorage.getItem("shortscene-project") || "null");
    if (saved && validateScene(saved).length === 0) return ensureBeatIds(saved);
  } catch {
    // Ignore broken local saves and fall back to the demo.
  }
  return ensureBeatIds(cloneScene(TEMPLATES.rpg));
}

function saveScene() {
  try {
    localStorage.setItem("shortscene-project", JSON.stringify(scene));
  } catch {
    setStatus(t("saveFailed"));
  }
  renderValidation();
}

function voiceSettings() {
  return normalizeVoiceSettings(scene.voice);
}

function speakCurrent() {
  const settings = voiceSettings();
  if (!settings.enabled || !playing || waitingForChoice || recording) return;
  if (spokenVisit === visitCounter) return;
  const text = beatSpeechText(currentBeat(), settings);
  if (!text) return;
  if (speakText(text, settings)) spokenVisit = visitCounter;
}

function stopVoice() {
  stopSpeaking();
  spokenVisit = -1;
}

function populateVoices() {
  const select = $("#voiceSelect");
  if (!select) return;
  const settings = voiceSettings();
  const voices = globalThis.speechSynthesis?.getVoices?.() || [];
  const sorted = [...voices].sort((a, b) => {
    const score = (voice) => (String(voice.lang).toLowerCase().startsWith("vi") ? 0 : 1);
    return score(a) - score(b) || String(a.name).localeCompare(String(b.name));
  });
  select.innerHTML =
    `<option value="">${escapeHtml(t("voiceAuto"))}</option>` +
    sorted
      .map((voice) => `<option value="${escapeHtml(voice.voiceURI)}" ${settings.voiceURI === voice.voiceURI ? "selected" : ""}>${escapeHtml(voice.name)} (${escapeHtml(voice.lang)})</option>`)
      .join("");
  $("#voiceHint").textContent = voices.length ? "" : t("voiceNone");
}

function syncVoiceControls() {
  const settings = voiceSettings();
  $("#voiceEnable").checked = settings.enabled;
  $("#voiceRate").value = settings.rate;
  $("#voicePitch").value = settings.pitch;
  populateVoices();
}

const OPTION_LABELS = {
  none: ["Không", "None"],
  "enter-left": ["Đi vào từ trái", "Enter from left"],
  "enter-right": ["Đi vào từ phải", "Enter from right"],
  hop: ["Nhảy", "Hop"],
  shake: ["Rung", "Shake"],
  "zoom-in": ["Phóng to dần", "Zoom in"],
  "zoom-out": ["Thu nhỏ dần", "Zoom out"],
  "fade-in": ["Hiện dần", "Fade in"],
  "pan-left": ["Lia trái", "Pan left"],
  "pan-right": ["Lia phải", "Pan right"],
  day: ["Ban ngày", "Day"],
  sunset: ["Hoàng hôn", "Sunset"],
  night: ["Ban đêm", "Night"],
  dark: ["Tối", "Dark"],
  rain: ["Mưa", "Rain"],
  snow: ["Tuyết", "Snow"],
  sparks: ["Tia lửa", "Sparks"],
  flash: ["Chớp sáng", "Flash"],
  idle: ["Đứng yên", "Idle"],
  attack: ["Tấn công", "Attack"],
  heal: ["Hồi phục", "Heal"],
  flee: ["Bỏ chạy", "Flee"],
};

function optionLabel(value) {
  const pair = OPTION_LABELS[value];
  return pair ? pair[lang === "en" ? 1 : 0] : value;
}

function enumOptions(values, current) {
  return values
    .map((value) => `<option value="${value}" ${current === value ? "selected" : ""}>${optionLabel(value)}</option>`)
    .join("");
}

function applyLanguage() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  $("#langToggle").textContent = t("langToggle");
  const support = videoFormatSupport();
  $("#mp4Hint").textContent = support.mp4 ? "" : t("mp4Unsupported");
  $("#aiScript").placeholder = t("aiScriptPlaceholder");
  syncVoiceControls();
}

function readImageFile(file, apply) {
  if (!file) return;
  if (!["image/png", "image/webp", "image/jpeg"].includes(file.type)) {
    setStatus(t("imageBadType"));
    return;
  }
  if (file.size > 1_900_000) {
    setStatus(t("imageTooBig"));
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    const dataUrl = String(reader.result || "");
    if (dataUrl.length > MAX_ASSET_DATA_URL_LENGTH) {
      setStatus(t("imageTooBig"));
      return;
    }
    apply(dataUrl);
    preloadSceneAssets(scene, draw);
    saveScene();
    renderEditor();
    draw();
  });
  reader.readAsDataURL(file);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function nextOptions(currentNext, defaultLabel) {
  const options = [
    `<option value="" ${currentNext === undefined ? "selected" : ""}>${defaultLabel}</option>`,
    `<option value="__end__" ${currentNext === null ? "selected" : ""}>${t("endScene")}</option>`,
  ];
  scene.beats.forEach((beat, index) => {
    if (!beat.id) return;
    options.push(
      `<option value="${escapeHtml(beat.id)}" ${currentNext === beat.id ? "selected" : ""}>Beat ${index + 1} (${escapeHtml(beat.id)})</option>`
    );
  });
  return options.join("");
}

function renderEditor() {
  ensureBeatIds(scene);
  $("#titleInput").value = scene.title;
  $("#themeSelect").value = scene.theme;
  $("#sceneBackgroundName").textContent = scene.backgroundImage ? "✓ PNG/WebP/JPG" : "";
  $("#sceneBackgroundRemove").disabled = !scene.backgroundImage;

  $("#characters").innerHTML = scene.characters
    .map(
      (character, index) => `
        <div class="character-card">
          <div class="grid-3">
            <label>${t("name")}
              <input data-character="${index}" data-field="name" value="${escapeHtml(character.name)}" maxlength="24" />
            </label>
            <label>${t("emoji")}
              <input data-character="${index}" data-field="emoji" value="${escapeHtml(character.emoji)}" maxlength="4" />
            </label>
            <label>${t("color")}
              <input data-character="${index}" data-field="color" type="color" value="${escapeHtml(character.color)}" />
            </label>
          </div>
          <label>${t("side")}
            <select data-character="${index}" data-field="side">
              <option value="left" ${character.side === "left" ? "selected" : ""}>${t("left")}</option>
              <option value="right" ${character.side === "right" ? "selected" : ""}>${t("right")}</option>
            </select>
          </label>
          <div class="asset-box">
            <strong>${t("characterImage")}</strong>
            <div class="row-actions">
              <label class="file-button">${t("uploadImage")}
                <input data-character-image="${index}" type="file" accept="image/png,image/webp,image/jpeg" hidden />
              </label>
              <button class="small" data-remove-character-image="${index}" type="button" ${character.image ? "" : "disabled"}>${t("removeImage")}</button>
            </div>
            <div class="grid-3">
              <label>${t("imageScale")}
                <input data-character="${index}" data-field="imageScale" type="number" min="0.2" max="3" step="0.05" value="${Number(character.imageScale || 1)}" />
              </label>
              <label>${t("offsetX")}
                <input data-character="${index}" data-field="offsetX" type="number" min="-540" max="540" step="5" value="${Number(character.offsetX || 0)}" />
              </label>
              <label>${t("offsetY")}
                <input data-character="${index}" data-field="offsetY" type="number" min="-540" max="540" step="5" value="${Number(character.offsetY || 0)}" />
              </label>
            </div>
            <label class="check-label">
              <input data-character="${index}" data-field="flip" type="checkbox" ${character.flip ? "checked" : ""} />
              ${t("flip")}
            </label>
            <div class="grid-2">
              <label>${t("mouthX")}
                <input data-character="${index}" data-field="mouthX" type="number" min="-260" max="260" step="2" value="${Number(character.mouthX || 0)}" />
              </label>
              <label>${t("mouthY")}
                <input data-character="${index}" data-field="mouthY" type="number" min="-260" max="260" step="2" value="${Number(character.mouthY ?? (character.image ? -118 : 0))}" />
              </label>
            </div>
          </div>
          <div class="asset-box">
            <strong>${t("modelTitle")}</strong>
            <p class="hint">${character.model ? `${escapeHtml(character.model.name || character.model.format)} · ${character.model.sessionOnly ? t("modelSession") : t("modelStored")}` : t("modelHint")}</p>
            <div class="row-actions">
              <label class="file-button">${t("uploadModel")}
                <input data-character-model="${index}" type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" hidden />
              </label>
              <button class="small" data-preview-model="${index}" type="button" ${character.model ? "" : "disabled"}>${t("previewModel")}</button>
              <button class="small" data-remove-model="${index}" type="button" ${character.model ? "" : "disabled"}>${t("removeModel")}</button>
            </div>
          </div>
        </div>`
    )
    .join("");

  $("#beats").innerHTML = scene.beats
    .map((beat, index) => {
      const speakerOptions = scene.characters
        .map(
          (character) =>
            `<option value="${escapeHtml(character.id)}" ${beat.speaker === character.id ? "selected" : ""}>${escapeHtml(character.name)}</option>`
        )
        .join("");
      const actionOptions = enumOptions(ACTIONS, beat.action || "idle");
      const choices = beat.choices
        ? `<div class="choice-editor">
            ${beat.choices
              .map(
                (choice, choiceIndex) => `
                  <div class="grid-2">
                    <label>${t("choice")} ${choiceIndex + 1}
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="label" value="${escapeHtml(choice.label)}" />
                    </label>
                    <label>${t("result")}
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="result" value="${escapeHtml(choice.result)}" />
                    </label>
                    <label>${t("scoreChange")}
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="score" type="number" value="${Number(choice.score || 0)}" />
                    </label>
                    <label>${t("hpChange")}
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="hp" type="number" value="${Number(choice.hp || 0)}" />
                    </label>
                    <label>${t("branchTo")}
                      <select data-beat="${index}" data-choice="${choiceIndex}" data-field="next">${nextOptions(choice.next, t("nextBeat"))}</select>
                    </label>
                  </div>`
              )
              .join("")}
            <button class="small" data-remove-choices="${index}" type="button">${t("removeChoices")}</button>
          </div>`
        : `<button class="small" data-add-choices="${index}" type="button">${t("addChoice")}</button>`;
      return `
        <article class="beat-card">
          <div class="row-between">
            <strong>${t("beat")} ${index + 1}</strong>
            <button class="small" data-delete-beat="${index}" type="button" ${scene.beats.length <= 1 ? "disabled" : ""}>${t("delete")}</button>
          </div>
          <div class="grid-3">
            <label>${t("speaker")}
              <select data-beat="${index}" data-field="speaker">${speakerOptions}</select>
            </label>
            <label>${t("action")}
              <select data-beat="${index}" data-field="action">${actionOptions}</select>
            </label>
            <label>${t("seconds")}
              <input data-beat="${index}" data-field="duration" type="number" min="0.8" max="12" step="0.1" value="${Number(beat.duration)}" />
            </label>
          </div>
          <div class="grid-2">
            <label>${t("beatId")}
              <input data-beat="${index}" data-field="id" value="${escapeHtml(beat.id || "")}" maxlength="40" />
            </label>
            <label>${t("thenGoTo")}
              <select data-beat="${index}" data-field="next">${nextOptions(beat.next, t("nextBeat"))}</select>
            </label>
          </div>
          <div class="grid-3">
            <label>${t("motion")}
              <select data-beat="${index}" data-field="motion">${enumOptions(MOTIONS, beat.motion || "none")}</select>
            </label>
            <label>${t("motionSeconds")}
              <input data-beat="${index}" data-field="motionDuration" type="number" min="0.1" max="30" step="0.1" value="${Number(beat.motionDuration || beat.duration)}" />
            </label>
            <label>${t("camera")}
              <select data-beat="${index}" data-field="camera">${enumOptions(CAMERAS, beat.camera || "none")}</select>
            </label>
            <label>${t("lighting")}
              <select data-beat="${index}" data-field="lighting">${enumOptions(LIGHTINGS, beat.lighting || "none")}</select>
            </label>
            <label>${t("vfx")}
              <select data-beat="${index}" data-field="vfx">${enumOptions(VFX, beat.vfx || "none")}</select>
            </label>
          </div>
          <div class="asset-box">
            <strong>${t("beatBackground")}</strong>
            <div class="row-actions">
              <label class="file-button">${t("uploadImage")}
                <input data-beat-background="${index}" type="file" accept="image/png,image/webp,image/jpeg" hidden />
              </label>
              <button class="small" data-remove-beat-background="${index}" type="button" ${beat.backgroundImage ? "" : "disabled"}>${t("removeImage")}</button>
            </div>
          </div>
          <label>${t("dialogue")}
            <textarea data-beat="${index}" data-field="text" maxlength="220">${escapeHtml(beat.text || "")}</textarea>
          </label>
          <label>${t("caption")}
            <input data-beat="${index}" data-field="caption" maxlength="220" value="${escapeHtml(beat.caption || "")}" />
          </label>
          ${choices}
        </article>`;
    })
    .join("");

  bindEditorEvents();
  renderValidation();
  draw();
}

function parseNextValue(value) {
  if (value === "") return undefined;
  if (value === "__end__") return null;
  return value;
}

function bindEditorEvents() {
  document.querySelectorAll("[data-character]").forEach((input) => {
    input.addEventListener("input", () => {
      const character = scene.characters[Number(input.dataset.character)];
      const field = input.dataset.field;
      if (field === "flip") character.flip = input.checked;
      else if (["imageScale", "offsetX", "offsetY", "mouthX", "mouthY"].includes(field)) character[field] = Number(input.value);
      else character[field] = input.value;
      saveScene();
      draw();
    });
  });

  document.querySelectorAll("[data-beat]").forEach((input) => {
    input.addEventListener("input", () => {
      const beat = scene.beats[Number(input.dataset.beat)];
      const field = input.dataset.field;
      if (input.dataset.choice !== undefined) {
        const choice = beat.choices[Number(input.dataset.choice)];
        if (field === "score" || field === "hp") {
          choice[field] = Number(input.value);
        } else if (field === "next") {
          const next = parseNextValue(input.value);
          if (next === undefined) delete choice.next;
          else choice.next = next;
        } else {
          choice[field] = input.value;
        }
      } else if (field === "duration" || field === "motionDuration") {
        beat[field] = Number(input.value);
      } else if (field === "next") {
        const next = parseNextValue(input.value);
        if (next === undefined) delete beat.next;
        else beat.next = next;
      } else if (field === "id") {
        const previousId = beat.id;
        beat.id = input.value;
        // Keep branch targets pointing at this beat while it is renamed.
        if (previousId && previousId !== beat.id) {
          for (const other of scene.beats) {
            if (other.next === previousId) other.next = beat.id;
            for (const choice of other.choices || []) {
              if (choice.next === previousId) choice.next = beat.id;
            }
          }
        }
      } else {
        beat[field] = input.value;
      }
      saveScene();
      draw();
    });
    // Refresh branch dropdown labels after an id rename is committed.
    if (input.dataset.field === "id") {
      input.addEventListener("change", renderEditor);
    }
  });

  document.querySelectorAll("[data-character-image]").forEach((input) => {
    input.addEventListener("change", () => {
      const character = scene.characters[Number(input.dataset.characterImage)];
      readImageFile(input.files?.[0], (dataUrl) => { character.image = dataUrl; });
      input.value = "";
    });
  });
  document.querySelectorAll("[data-remove-character-image]").forEach((button) => {
    button.addEventListener("click", () => {
      delete scene.characters[Number(button.dataset.removeCharacterImage)].image;
      saveScene(); renderEditor(); draw();
    });
  });
  document.querySelectorAll("[data-beat-background]").forEach((input) => {
    input.addEventListener("change", () => {
      const beat = scene.beats[Number(input.dataset.beatBackground)];
      readImageFile(input.files?.[0], (dataUrl) => { beat.backgroundImage = dataUrl; });
      input.value = "";
    });
  });
  document.querySelectorAll("[data-remove-beat-background]").forEach((button) => {
    button.addEventListener("click", () => {
      delete scene.beats[Number(button.dataset.removeBeatBackground)].backgroundImage;
      saveScene(); renderEditor(); draw();
    });
  });
  document.querySelectorAll("[data-character-model]").forEach((input) => {
    input.addEventListener("change", () => {
      const index = Number(input.dataset.characterModel);
      const file = input.files?.[0];
      input.value = "";
      if (file) readModelFile(scene.characters[index], index, file);
    });
  });
  document.querySelectorAll("[data-preview-model]").forEach((button) => {
    button.addEventListener("click", () => previewCharacterModel(Number(button.dataset.previewModel)));
  });
  document.querySelectorAll("[data-remove-model]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.removeModel);
      delete scene.characters[index].model;
      const url = sessionModelUrls.get(index);
      if (url) { URL.revokeObjectURL(url); sessionModelUrls.delete(index); }
      if (modelPreviewCharacter === index) {
        modelPreview?.dispose(); modelPreview = null; modelPreviewCharacter = -1;
        $("#modelPoster").disabled = true;
        $("#modelStatus").textContent = "";
      }
      saveScene(); renderEditor(); draw();
    });
  });
  document.querySelectorAll("[data-delete-beat]").forEach((button) => {
    button.addEventListener("click", () => {
      const [removed] = scene.beats.splice(Number(button.dataset.deleteBeat), 1);
      if (removed?.id) {
        for (const beat of scene.beats) {
          if (beat.next === removed.id) delete beat.next;
          for (const choice of beat.choices || []) {
            if (choice.next === removed.id) delete choice.next;
          }
        }
      }
      beatIndex = Math.min(beatIndex, scene.beats.length - 1);
      resetPlayback();
      saveScene();
      renderEditor();
    });
  });
  document.querySelectorAll("[data-add-choices]").forEach((button) => {
    button.addEventListener("click", () => {
      scene.beats[Number(button.dataset.addChoices)].choices = [
        { label: t("choiceA"), result: t("choiceAResult"), score: 10, hp: 0 },
        { label: t("choiceB"), result: t("choiceBResult"), score: 0, hp: -10 },
      ];
      resetPlayback();
      saveScene();
      renderEditor();
    });
  });
  document.querySelectorAll("[data-remove-choices]").forEach((button) => {
    button.addEventListener("click", () => {
      delete scene.beats[Number(button.dataset.removeChoices)].choices;
      resetPlayback();
      saveScene();
      renderEditor();
    });
  });
}

function readModelFile(character, index, file) {
  const plan = planModelStorage(file);
  if (!plan.ok) { setStatus(t("modelBadType")); return; }
  const finish = (model, sessionUrl) => {
    character.model = {
      name: file.name,
      format: plan.format,
      sessionOnly: plan.sessionOnly,
      scale: Number(character.model?.scale || 1),
      rotationY: Number(character.model?.rotationY || 0),
      ...(model?.dataUrl ? { dataUrl: model.dataUrl } : {}),
    };
    if (sessionUrl) sessionModelUrls.set(index, sessionUrl);
    saveScene(); renderEditor();
    previewCharacterModel(index);
  };
  if (plan.sessionOnly) {
    finish(null, URL.createObjectURL(file));
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => finish({ dataUrl: String(reader.result || "") }, null));
  reader.readAsDataURL(file);
}

async function previewCharacterModel(index) {
  const character = scene.characters[index];
  const source = sessionModelUrls.get(index) || character?.model?.dataUrl;
  if (!character?.model || !source) {
    $("#modelStatus").textContent = t("modelSession");
    return;
  }
  $("#modelStatus").textContent = t("modelLoading");
  try {
    modelPreview?.dispose();
    modelPreview = await createModelPreview($("#modelPreview"), source, {
      scale: Number(character.model.scale || 1),
      rotationY: Number(character.model.rotationY || 0),
      onRotate: (degrees) => {
        character.model.rotationY = degrees;
        $("#modelRotation").value = Math.max(-180, Math.min(180, degrees));
        saveScene();
      },
    });
    modelPreviewCharacter = index;
    $("#modelScale").value = Number(character.model.scale || 1);
    $("#modelRotation").value = Math.max(-180, Math.min(180, Number(character.model.rotationY || 0)));
    $("#modelPoster").disabled = false;
    $("#modelStatus").textContent =
      `${character.name} · ${character.model.name || character.model.format} · ${t("modelDragHint")}`;
    document.querySelector(".model-box")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch {
    modelPreview = null;
    modelPreviewCharacter = -1;
    $("#modelPoster").disabled = true;
    $("#modelStatus").textContent = t("modelFailed");
  }
}

function renderValidation() {
  const errors = validateScene(scene);
  const element = $("#validation");
  element.className = `validation ${errors.length ? "error" : "ok"}`;
  element.textContent = errors.length
    ? errors.join(" ")
    : `${t("validScene")} · ${scene.beats.length} ${t("beatsWord")} · ${sceneDuration(scene).toFixed(1)} ${t("secondsWord")}`;
  $("#exportVideo").disabled = errors.length > 0 || Boolean(recording);
  $("#exportMp4").disabled = errors.length > 0 || Boolean(recording) || !videoFormatSupport().mp4;
  $("#exportHtml").disabled = errors.length > 0;
  $("#exportGodot").disabled = errors.length > 0;
  $("#exportBlender").disabled = errors.length > 0;
}

function currentBeat() {
  return scene.beats[beatIndex];
}

function linearTime() {
  return beatStartTime(scene, beatIndex) + beatElapsed;
}

function activeOverlay() {
  if (waitingForChoice && currentBeat()?.choices) {
    return { type: "choices", choices: currentBeat().choices, selectedIndex: -1 };
  }
  if (resultOverlay && performance.now() < resultOverlay.expiresAt) {
    return { type: "result", label: resultOverlay.label, text: resultOverlay.text };
  }
  return null;
}

function currentView() {
  const duration = sceneDuration(scene);
  return {
    beatIndex,
    beatTime: beatElapsed,
    time: animationTime,
    hp: gameState.hp,
    score: gameState.score,
    progress: duration ? linearTime() / duration : 0,
    overlay: activeOverlay(),
    mouthOpen: playing && !waitingForChoice
      ? mouthOpenAmount(beatSpeechText(currentBeat(), voiceSettings()), beatElapsed, {
          rate: voiceSettings().rate,
          duration: Number(currentBeat()?.duration || 0),
        })
      : 0,
    onAssetLoad: () => draw(),
  };
}

function draw() {
  drawScene(ctx, scene, currentView());
  if (recording?.exportCtx) {
    const exportCtx = recording.exportCtx;
    exportCtx.save();
    exportCtx.scale(VIDEO_EXPORT.width / 540, VIDEO_EXPORT.height / 960);
    drawScene(exportCtx, scene, currentView());
    exportCtx.restore();
  }
  updateTransport();
}

function updateTransport() {
  const duration = sceneDuration(scene);
  $("#playPause").textContent = ended ? t("replay") : playing ? t("pause") : t("play");
  $("#scrub").value = duration ? Math.round((linearTime() / duration) * 1000) : 0;
  $("#timeLabel").textContent = `${linearTime().toFixed(1)} / ${duration.toFixed(1)}s`;
  $("#hpLabel").textContent = gameState.hp;
  $("#scoreLabel").textContent = gameState.score;
  $("#resultLabel").textContent = gameState.result;
}

function enterBeat(index) {
  visitCounter += 1;
  beatIndex = index;
  beatElapsed = 0;
  answeredThisVisit = false;
  waitingForChoice = false;
  $("#choiceOverlay").hidden = true;
}

function resetPlayback() {
  stopVoice();
  playing = false;
  ended = false;
  resultOverlay = null;
  gameState = { hp: 100, score: 0, result: t("choicesHint") };
  enterBeat(0);
  draw();
}

function advance(choice) {
  const next = nextBeatIndex(scene, beatIndex, choice);
  if (next === null) {
    ended = true;
    playing = false;
    beatElapsed = Number(currentBeat()?.duration || 0);
    draw();
    maybeFinishRecording();
  } else {
    enterBeat(next);
    draw();
    speakCurrent();
  }
}

function showChoices() {
  waitingForChoice = true;
  playing = false;
  stopVoice();
  // The buttons are painted on the canvas (so WebM shows them); the DOM
  // copies stay available for keyboard/screen-reader users.
  const overlay = $("#choiceOverlay");
  overlay.innerHTML = currentBeat().choices
    .map((choice, index) => `<button type="button" data-choice-index="${index}">${index + 1}. ${escapeHtml(choice.label)}</button>`)
    .join("");
  overlay.hidden = false;
  overlay.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => choose(Number(button.dataset.choiceIndex)));
  });
  draw();
  if (recording) {
    const waitingBeat = beatIndex;
    window.setTimeout(() => {
      if (recording && waitingForChoice && beatIndex === waitingBeat) choose(0);
    }, 850);
  }
}

function choose(choiceIndex) {
  if (!waitingForChoice) return;
  const choice = currentBeat()?.choices?.[choiceIndex];
  if (!choice) return;
  gameState = applyChoice(gameState, choice);
  resultOverlay = {
    label: choice.label,
    text: choice.result,
    expiresAt: performance.now() + 2400,
  };
  answeredThisVisit = true;
  waitingForChoice = false;
  $("#choiceOverlay").hidden = true;
  playing = true;
  advance(choice);
}

function tick(now) {
  const delta = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;

  if (recording && now - recording.startedAt > recording.maxMs) {
    // Branch loops must not record forever.
    ended = true;
    playing = false;
    finishRecording();
  }

  if (playing && !waitingForChoice && !ended) {
    animationTime += delta;
    beatElapsed += delta;
    const beat = currentBeat();
    const duration = Number(beat?.duration || 0);
    if (beat?.choices && !answeredThisVisit && beatElapsed >= duration * 0.72) {
      showChoices();
    } else if (beatElapsed >= duration) {
      advance(undefined);
    } else {
      draw();
    }
  } else if (waitingForChoice || activeOverlay()) {
    // Keep the background/characters alive behind the on-canvas
    // choice and result overlays, including while recording.
    animationTime += delta;
    draw();
    maybeFinishRecording();
  }
  requestAnimationFrame(tick);
}

function setStatus(message) {
  $("#exportStatus").textContent = message;
}

function aiOptions() {
  return {
    genre: $("#aiGenre").value,
    targetSeconds: Number($("#aiDuration").value) || 45,
    branching: $("#aiBranching").checked,
  };
}

function setAiStatus(message) {
  $("#aiStatus").textContent = message;
}

function previewAiScene(candidate, fixes = []) {
  pendingAiScene = candidate;
  const summary = summarizeScene(candidate);
  const fixText = fixes.length ? ` ${t("aiFixes")}: ${fixes.join(" ")}` : "";
  setAiStatus(
    `${t("aiPreviewSummary")}: “${summary.title}” · ${summary.beats} ${t("beatsWord")} · ` +
      `${summary.characters} ${t("aiCharactersWord")} · ${summary.choices} ${t("aiChoicesWord")} · ` +
      `~${summary.seconds} ${t("secondsWord")}.${fixText}`
  );
  $("#aiApply").disabled = false;
}

function applyAiScene() {
  if (!pendingAiScene) return;
  aiUndoStack.push(scene);
  scene = ensureBeatIds(cloneScene(pendingAiScene));
  pendingAiScene = null;
  $("#aiApply").disabled = true;
  $("#aiUndo").disabled = !aiUndoStack.canUndo();
  stopVoice();
  resetPlayback();
  preloadSceneAssets(scene, draw);
  saveScene();
  renderEditor();
  setAiStatus(t("aiApplied"));
}

function previewAiJsonText(text) {
  const parsed = extractJson(text);
  const { scene: normalized, fixes, errors } = normalizeAiScene(parsed, aiOptions());
  if (!normalized) throw new Error(errors.join(" "));
  previewAiScene(normalized, fixes);
}

const AI_SESSION_KEYS = {
  base: "shortscene-ai-base",
  model: "shortscene-ai-model",
  key: "shortscene-ai-key",
};

function restoreAiApiFields() {
  try {
    $("#aiApiBase").value = sessionStorage.getItem(AI_SESSION_KEYS.base) || "";
    $("#aiApiModel").value = sessionStorage.getItem(AI_SESSION_KEYS.model) || "";
    $("#aiApiKey").value = sessionStorage.getItem(AI_SESSION_KEYS.key) || "";
  } catch {
    // sessionStorage may be unavailable; the fields still work per-page.
  }
}

function rememberAiApiFields() {
  try {
    sessionStorage.setItem(AI_SESSION_KEYS.base, $("#aiApiBase").value.trim());
    sessionStorage.setItem(AI_SESSION_KEYS.model, $("#aiApiModel").value.trim());
    // The key lives only in sessionStorage: gone when the tab closes,
    // never in localStorage, the scene, or any export.
    sessionStorage.setItem(AI_SESSION_KEYS.key, $("#aiApiKey").value);
  } catch {
    // Ignore storage failures; the key stays in the field for this page.
  }
}

async function callAiApi() {
  const script = $("#aiScript").value.trim();
  if (!script) {
    setAiStatus(t("aiNeedScript"));
    return;
  }
  rememberAiApiFields();
  const button = $("#aiApiCall");
  button.disabled = true;
  setAiStatus(t("aiApiCalling"));
  try {
    const prompt = buildAiPrompt(script, aiOptions());
    const { url, options } = buildApiRequest({
      baseUrl: $("#aiApiBase").value,
      model: $("#aiApiModel").value,
      apiKey: $("#aiApiKey").value,
      prompt,
    });
    let response;
    try {
      response = await fetch(url, options);
    } catch {
      throw new Error(describeApiError(0));
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(describeApiError(response.status, data?.error?.message || ""));
    }
    const content = parseApiResponse(data);
    $("#aiJson").value = content;
    previewAiJsonText(content);
  } catch (error) {
    setAiStatus(error.message);
  } finally {
    button.disabled = false;
  }
}

function maybeFinishRecording() {
  if (!recording || !ended) return;
  if (activeOverlay()) return; // let the result stay on screen first
  finishRecording();
}

function finishRecording() {
  if (!recording) return;
  const active = recording;
  recording = null;
  active.stop();
}

function exportVideo(format = "webm") {
  resetPlayback();
  preloadSceneAssets(scene, draw);
  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = VIDEO_EXPORT.width;
  exportCanvas.height = VIDEO_EXPORT.height;
  const exportCtx = exportCanvas.getContext("2d");
  const stop = recordCanvasVideo(exportCanvas, `${slugify(scene.title)}.${format}`, {
    format,
    fps: VIDEO_EXPORT.fps,
    onStatus: setStatus,
    onDone: () => {
      setStatus(`${t(format === "mp4" ? "recordedMp4" : "recordedWebm")} ${t("videoNoVoice")}`);
      renderValidation();
    },
  });
  if (!stop) return;
  recording = {
    stop,
    exportCanvas,
    exportCtx,
    startedAt: performance.now(),
    maxMs: Math.max(45000, sceneDuration(scene) * 3000),
  };
  playing = true;
  setStatus(t("recording"));
  renderValidation();
  draw();
}

$("#titleInput").addEventListener("input", (event) => {
  scene.title = event.target.value;
  saveScene();
  draw();
});
$("#themeSelect").addEventListener("change", (event) => {
  scene.theme = event.target.value;
  saveScene();
  draw();
});
$("#langToggle").addEventListener("click", () => {
  lang = lang === "vi" ? "en" : "vi";
  localStorage.setItem("shortscene-lang", lang);
  applyLanguage();
  renderEditor();
  updateTransport();
});
$("#sceneBackgroundInput").addEventListener("change", (event) => {
  readImageFile(event.target.files?.[0], (dataUrl) => { scene.backgroundImage = dataUrl; });
  event.target.value = "";
});
$("#sceneBackgroundRemove").addEventListener("click", () => {
  delete scene.backgroundImage;
  saveScene(); renderEditor(); draw();
});
$("#templateSelect").addEventListener("change", (event) => {
  scene = ensureBeatIds(cloneScene(TEMPLATES[event.target.value]));
  resetPlayback();
  saveScene();
  renderEditor();
});
$("#addBeat").addEventListener("click", () => {
  scene.beats.push({
    speaker: scene.characters[0].id,
    text: t("newLine"),
    action: "idle",
    duration: 2.4,
  });
  ensureBeatIds(scene);
  saveScene();
  renderEditor();
});
$("#playPause").addEventListener("click", () => {
  if (ended) resetPlayback();
  if (!waitingForChoice) playing = !playing;
  if (playing) speakCurrent(); else stopVoice();
  updateTransport();
});
$("#heroPlay").addEventListener("click", () => {
  document.querySelector("#studio").scrollIntoView({ behavior: "smooth" });
  if (ended) resetPlayback();
  if (!waitingForChoice) playing = true;
  speakCurrent();
  updateTransport();
});
$("#restart").addEventListener("click", resetPlayback);
$("#scrub").addEventListener("input", (event) => {
  stopVoice();
  const target = (Number(event.target.value) / 1000) * sceneDuration(scene);
  const current = beatAtTime(scene, target);
  if (current) {
    ended = false;
    resultOverlay = null;
    enterBeat(current.index);
    beatElapsed = current.beatTime;
  }
  draw();
});
canvas.addEventListener("click", (event) => {
  if (!waitingForChoice || !currentBeat()?.choices) return;
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
  const index = choiceButtonRects(currentBeat().choices.length).findIndex(
    (button) =>
      x >= button.x &&
      x <= button.x + button.width &&
      y >= button.y &&
      y <= button.y + button.height
  );
  if (index >= 0) choose(index);
});
$("#exportJson").addEventListener("click", () => {
  exportSceneJson(scene);
  setStatus(t("jsonDownloaded"));
});
$("#exportHtml").addEventListener("click", () => {
  exportStandaloneHtml(scene);
  setStatus(t("htmlDownloaded"));
});
$("#exportPoster").addEventListener("click", () => {
  draw();
  exportPosterPng(canvas, scene, (posterCtx) => drawScene(posterCtx, scene, currentView()));
  setStatus(t("posterDownloaded"));
});
$("#exportSprites").addEventListener("click", () => {
  exportSpriteSheet(scene);
  setStatus(t("spritesDownloaded"));
});
$("#exportVideo").addEventListener("click", () => exportVideo("webm"));
$("#exportMp4").addEventListener("click", () => exportVideo("mp4"));
function updateVoiceSettings(patch) {
  scene.voice = { ...voiceSettings(), ...patch };
  saveScene();
}
$("#voiceEnable").addEventListener("change", (event) => {
  updateVoiceSettings({ enabled: event.target.checked });
  if (event.target.checked) speakCurrent(); else stopVoice();
});
$("#voiceSelect").addEventListener("change", (event) => {
  updateVoiceSettings({ voiceURI: event.target.value });
});
$("#voiceRate").addEventListener("input", (event) => {
  updateVoiceSettings({ rate: Number(event.target.value) });
});
$("#voicePitch").addEventListener("input", (event) => {
  updateVoiceSettings({ pitch: Number(event.target.value) });
});
$("#voiceTest").addEventListener("click", () => {
  const settings = { ...voiceSettings(), enabled: true };
  const text = beatSpeechText(currentBeat(), settings) || "Xin chào, đây là giọng lồng tiếng của ShortScene.";
  if (!speakText(text, settings)) $("#voiceHint").textContent = t("voiceNone");
});
$("#modelScale").addEventListener("input", (event) => {
  const character = scene.characters[modelPreviewCharacter];
  if (!character?.model) return;
  character.model.scale = Number(event.target.value);
  modelPreview?.setScale(character.model.scale);
  saveScene();
});
$("#modelRotation").addEventListener("input", (event) => {
  const character = scene.characters[modelPreviewCharacter];
  if (!character?.model) return;
  character.model.rotationY = Number(event.target.value);
  modelPreview?.setRotationY(character.model.rotationY);
  saveScene();
});
$("#modelPoster").addEventListener("click", () => {
  const character = scene.characters[modelPreviewCharacter];
  if (!character || !modelPreview) return;
  character.image = modelPreview.snapshotPng();
  saveScene(); renderEditor(); draw();
});
$("#exportGodot").addEventListener("click", () => {
  downloadBytes(buildGodotZip(scene), `${slugify(scene.title)}-godot.zip`, "application/zip");
  setStatus(t("godotDownloaded"));
});
$("#exportBlender").addEventListener("click", () => {
  downloadBlob(
    new Blob([buildBlenderScript(scene)], { type: "text/x-python" }),
    `${slugify(scene.title)}-blender.py`
  );
  setStatus(t("blenderDownloaded"));
});
$("#aiOffline").addEventListener("click", () => {
  const script = $("#aiScript").value.trim();
  if (!script) {
    setAiStatus(t("aiNeedScript"));
    return;
  }
  try {
    previewAiScene(parseScriptOffline(script, aiOptions()));
  } catch (error) {
    setAiStatus(error.message);
  }
});
$("#aiPrompt").addEventListener("click", () => {
  const script = $("#aiScript").value.trim();
  if (!script) {
    setAiStatus(t("aiNeedScript"));
    return;
  }
  $("#aiPromptOut").value = buildAiPrompt(script, aiOptions());
  $("#aiPromptOut").select();
});
$("#aiCopyPrompt").addEventListener("click", async () => {
  if (!$("#aiPromptOut").value) $("#aiPrompt").click();
  if (!$("#aiPromptOut").value) return;
  try {
    await navigator.clipboard.writeText($("#aiPromptOut").value);
  } catch {
    $("#aiPromptOut").select();
    document.execCommand?.("copy");
  }
  setAiStatus(t("aiPromptCopied"));
});
$("#aiPreview").addEventListener("click", () => {
  try {
    previewAiJsonText($("#aiJson").value);
  } catch (error) {
    pendingAiScene = null;
    $("#aiApply").disabled = true;
    setAiStatus(error.message);
  }
});
$("#aiApply").addEventListener("click", applyAiScene);
$("#aiUndo").addEventListener("click", () => {
  const previous = aiUndoStack.undo();
  if (!previous) return;
  scene = ensureBeatIds(previous);
  $("#aiUndo").disabled = !aiUndoStack.canUndo();
  stopVoice();
  resetPlayback();
  preloadSceneAssets(scene, draw);
  saveScene();
  renderEditor();
  setAiStatus(t("aiUndone"));
});
$("#aiApiCall").addEventListener("click", callAiApi);
$("#aiApiClearKey").addEventListener("click", () => {
  $("#aiApiKey").value = "";
  try {
    sessionStorage.removeItem(AI_SESSION_KEYS.key);
  } catch {
    // Nothing else to clear.
  }
  setAiStatus(t("aiApiKeyCleared"));
});
restoreAiApiFields();
$("#importJson").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    const errors = validateScene(imported);
    if (errors.length) throw new Error(errors.join(" "));
    scene = ensureBeatIds(imported);
    resetPlayback();
    saveScene();
    renderEditor();
    setStatus(`${t("imported")} ${file.name}.`);
  } catch (error) {
    setStatus(`${t("importFailed")}: ${error.message}`);
  } finally {
    event.target.value = "";
  }
});

window.addEventListener("keydown", (event) => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
  if (event.code === "Space") {
    event.preventDefault();
    $("#playPause").click();
  } else if (event.key.toLowerCase() === "r") {
    resetPlayback();
  } else if (waitingForChoice && ["1", "2"].includes(event.key)) {
    choose(Number(event.key) - 1);
  }
});

if (globalThis.speechSynthesis) {
  globalThis.speechSynthesis.addEventListener?.("voiceschanged", populateVoices);
}
applyLanguage();
preloadSceneAssets(scene, draw);
renderEditor();
resetPlayback();
requestAnimationFrame(tick);
