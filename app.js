/**
 * ShortScene studio: scene editor + playback wiring.
 * Drawing lives in src/render.js and exporters in src/export.js, so
 * the preview, the WebM recording and the standalone HTML game all
 * render through the same code.
 */
import {
  ACTIONS,
  applyChoice,
  beatAtTime,
  beatStartTime,
  cloneScene,
  ensureBeatIds,
  nextBeatIndex,
  sceneDuration,
  validateScene,
} from "./src/scene.js";
import { choiceButtonRects, drawScene } from "./src/render.js";
import {
  exportPosterPng,
  exportSceneJson,
  exportSpriteSheet,
  exportStandaloneHtml,
  recordWebm,
  slugify,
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
let gameState = { hp: 100, score: 0, result: "Choices change HP and score." };
let lastFrame = performance.now();
let recording = null;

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
  localStorage.setItem("shortscene-project", JSON.stringify(scene));
  renderValidation();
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
    `<option value="__end__" ${currentNext === null ? "selected" : ""}>End scene</option>`,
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

  $("#characters").innerHTML = scene.characters
    .map(
      (character, index) => `
        <div class="character-card">
          <div class="grid-3">
            <label>Name
              <input data-character="${index}" data-field="name" value="${escapeHtml(character.name)}" maxlength="24" />
            </label>
            <label>Emoji
              <input data-character="${index}" data-field="emoji" value="${escapeHtml(character.emoji)}" maxlength="4" />
            </label>
            <label>Color
              <input data-character="${index}" data-field="color" type="color" value="${escapeHtml(character.color)}" />
            </label>
          </div>
          <label>Side
            <select data-character="${index}" data-field="side">
              <option value="left" ${character.side === "left" ? "selected" : ""}>Left</option>
              <option value="right" ${character.side === "right" ? "selected" : ""}>Right</option>
            </select>
          </label>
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
      const actionOptions = ACTIONS.map(
        (action) => `<option value="${action}" ${beat.action === action ? "selected" : ""}>${action}</option>`
      ).join("");
      const choices = beat.choices
        ? `<div class="choice-editor">
            ${beat.choices
              .map(
                (choice, choiceIndex) => `
                  <div class="grid-2">
                    <label>Choice ${choiceIndex + 1}
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="label" value="${escapeHtml(choice.label)}" />
                    </label>
                    <label>Result
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="result" value="${escapeHtml(choice.result)}" />
                    </label>
                    <label>Score change
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="score" type="number" value="${Number(choice.score || 0)}" />
                    </label>
                    <label>HP change
                      <input data-beat="${index}" data-choice="${choiceIndex}" data-field="hp" type="number" value="${Number(choice.hp || 0)}" />
                    </label>
                    <label>Then go to (branch)
                      <select data-beat="${index}" data-choice="${choiceIndex}" data-field="next">${nextOptions(choice.next, "Next beat")}</select>
                    </label>
                  </div>`
              )
              .join("")}
            <button class="small" data-remove-choices="${index}" type="button">Remove choices</button>
          </div>`
        : `<button class="small" data-add-choices="${index}" type="button">＋ Add player choice</button>`;
      return `
        <article class="beat-card">
          <div class="row-between">
            <strong>Beat ${index + 1}</strong>
            <button class="small" data-delete-beat="${index}" type="button" ${scene.beats.length <= 1 ? "disabled" : ""}>Delete</button>
          </div>
          <div class="grid-3">
            <label>Speaker
              <select data-beat="${index}" data-field="speaker">${speakerOptions}</select>
            </label>
            <label>Action
              <select data-beat="${index}" data-field="action">${actionOptions}</select>
            </label>
            <label>Seconds
              <input data-beat="${index}" data-field="duration" type="number" min="0.8" max="12" step="0.1" value="${Number(beat.duration)}" />
            </label>
          </div>
          <div class="grid-2">
            <label>Beat id
              <input data-beat="${index}" data-field="id" value="${escapeHtml(beat.id || "")}" maxlength="40" />
            </label>
            <label>Then go to
              <select data-beat="${index}" data-field="next">${nextOptions(beat.next, "Next beat")}</select>
            </label>
          </div>
          <label>Dialogue / caption
            <textarea data-beat="${index}" data-field="text" maxlength="220">${escapeHtml(beat.text)}</textarea>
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
      character[input.dataset.field] = input.value;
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
      } else if (field === "duration") {
        beat.duration = Number(input.value);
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
        { label: "Choice A", result: "Something good happens. +10 score.", score: 10, hp: 0 },
        { label: "Choice B", result: "It works, but it costs you. −10 HP.", score: 0, hp: -10 },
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

function renderValidation() {
  const errors = validateScene(scene);
  const element = $("#validation");
  element.className = `validation ${errors.length ? "error" : "ok"}`;
  element.textContent = errors.length
    ? errors.join(" ")
    : `✓ Valid scene · ${scene.beats.length} beats · ${sceneDuration(scene).toFixed(1)} seconds`;
  $("#exportVideo").disabled = errors.length > 0 || Boolean(recording);
  $("#exportHtml").disabled = errors.length > 0;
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

function draw() {
  const duration = sceneDuration(scene);
  drawScene(ctx, scene, {
    beatIndex,
    beatTime: beatElapsed,
    time: animationTime,
    hp: gameState.hp,
    score: gameState.score,
    progress: duration ? linearTime() / duration : 0,
    overlay: activeOverlay(),
  });
  updateTransport();
}

function updateTransport() {
  const duration = sceneDuration(scene);
  $("#playPause").textContent = ended ? "↺ Replay" : playing ? "⏸ Pause" : "▶ Play";
  $("#scrub").value = duration ? Math.round((linearTime() / duration) * 1000) : 0;
  $("#timeLabel").textContent = `${linearTime().toFixed(1)} / ${duration.toFixed(1)}s`;
  $("#hpLabel").textContent = gameState.hp;
  $("#scoreLabel").textContent = gameState.score;
  $("#resultLabel").textContent = gameState.result;
}

function enterBeat(index) {
  beatIndex = index;
  beatElapsed = 0;
  answeredThisVisit = false;
  waitingForChoice = false;
  $("#choiceOverlay").hidden = true;
}

function resetPlayback() {
  playing = false;
  ended = false;
  resultOverlay = null;
  gameState = { hp: 100, score: 0, result: "Choices change HP and score." };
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
  }
}

function showChoices() {
  waitingForChoice = true;
  playing = false;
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

function exportVideo() {
  resetPlayback();
  const stop = recordWebm(canvas, `${slugify(scene.title)}.webm`, {
    onStatus: setStatus,
    onDone: () => {
      setStatus("WebM short downloaded. Choices and results are drawn into the video; the first option was auto-selected while recording.");
      renderValidation();
    },
  });
  if (!stop) return;
  recording = {
    stop,
    startedAt: performance.now(),
    maxMs: Math.max(45000, sceneDuration(scene) * 3000),
  };
  playing = true;
  setStatus("Recording the full scene… keep this tab visible.");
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
$("#templateSelect").addEventListener("change", (event) => {
  scene = ensureBeatIds(cloneScene(TEMPLATES[event.target.value]));
  resetPlayback();
  saveScene();
  renderEditor();
});
$("#addBeat").addEventListener("click", () => {
  scene.beats.push({
    speaker: scene.characters[0].id,
    text: "New line. Make it count.",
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
  updateTransport();
});
$("#heroPlay").addEventListener("click", () => {
  document.querySelector("#studio").scrollIntoView({ behavior: "smooth" });
  if (ended) resetPlayback();
  if (!waitingForChoice) playing = true;
  updateTransport();
});
$("#restart").addEventListener("click", resetPlayback);
$("#scrub").addEventListener("input", (event) => {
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
  setStatus("Scene JSON downloaded.");
});
$("#exportHtml").addEventListener("click", () => {
  exportStandaloneHtml(scene);
  setStatus("Playable HTML game downloaded. It works offline and keeps the theme, animation, choices, results and branches.");
});
$("#exportPoster").addEventListener("click", () => {
  draw();
  exportPosterPng(canvas, scene);
  setStatus("Poster PNG downloaded.");
});
$("#exportSprites").addEventListener("click", () => {
  exportSpriteSheet(scene);
  setStatus("Character sprite sheet downloaded.");
});
$("#exportVideo").addEventListener("click", exportVideo);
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
    setStatus(`Imported ${file.name}.`);
  } catch (error) {
    setStatus(`Import failed: ${error.message}`);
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

renderEditor();
resetPlayback();
requestAnimationFrame(tick);
