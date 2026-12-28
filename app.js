import {
  ACTIONS,
  applyChoice,
  beatAtTime,
  cloneScene,
  sceneDuration,
  validateScene,
} from "./src/scene.js";

const TEMPLATES = {
  rpg: {
    title: "The Moon Gate",
    theme: "night",
    characters: [
      { id: "mira", name: "Mira", emoji: "🧙", color: "#8b5cf6", side: "left" },
      { id: "bram", name: "Bram", emoji: "🛡️", color: "#f59e0b", side: "right" },
    ],
    beats: [
      { speaker: "mira", text: "The moon gate opens for exactly ten seconds.", action: "hop", duration: 2.4 },
      { speaker: "bram", text: "Then we run. No heroic speeches this time.", action: "shake", duration: 2.4 },
      {
        speaker: "mira",
        text: "A shadow blocks the bridge. What do we do?",
        action: "idle",
        duration: 3,
        choices: [
          { label: "Cast Moonlight", result: "The shadow melts into fireflies. +20 score.", score: 20, hp: 0 },
          { label: "Charge through", result: "You cross, but the shadow bites your shield. −15 HP, +10 score.", score: 10, hp: -15 },
        ],
      },
      { speaker: "bram", text: "We made it. Roll credits before something else wakes up.", action: "heal", duration: 2.6 },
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
      { speaker: "voice", text: "Lan… I am still inside locker four.", action: "shake", duration: 2.5 },
      { speaker: "lan", text: "That is impossible. We graduated ten years ago.", action: "hop", duration: 2.5 },
      {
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
      { speaker: "viewer", text: "I still do not know what this video is about.", action: "shake", duration: 2.4 },
      { speaker: "creator", text: "Then the hook failed. Show the result first.", action: "hop", duration: 2.4 },
      {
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
let currentTime = 0;
let playing = false;
let lastFrame = performance.now();
let gameState = { hp: 100, score: 0, result: "Choices change HP and score." };
let answeredChoices = new Set();
let waitingForChoice = null;
let recording = null;

function loadScene() {
  try {
    const saved = JSON.parse(localStorage.getItem("shortscene-project") || "null");
    if (saved && validateScene(saved).length === 0) return saved;
  } catch {
    // Ignore broken local saves and fall back to the demo.
  }
  return cloneScene(TEMPLATES.rpg);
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

function renderEditor() {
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
      if (input.dataset.choice !== undefined) {
        const choice = beat.choices[Number(input.dataset.choice)];
        choice[input.dataset.field] =
          input.dataset.field === "score" || input.dataset.field === "hp"
            ? Number(input.value)
            : input.value;
      } else if (input.dataset.field === "duration") {
        beat.duration = Number(input.value);
      } else {
        beat[input.dataset.field] = input.value;
      }
      saveScene();
      draw();
    });
  });

  document.querySelectorAll("[data-delete-beat]").forEach((button) => {
    button.addEventListener("click", () => {
      scene.beats.splice(Number(button.dataset.deleteBeat), 1);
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

function resetPlayback() {
  currentTime = 0;
  playing = false;
  waitingForChoice = null;
  answeredChoices = new Set();
  gameState = { hp: 100, score: 0, result: "Choices change HP and score." };
  $("#choiceOverlay").hidden = true;
  updateTransport();
  draw();
}

function updateTransport() {
  const duration = sceneDuration(scene);
  $("#playPause").textContent = playing ? "⏸ Pause" : "▶ Play";
  $("#scrub").value = duration ? Math.round((currentTime / duration) * 1000) : 0;
  $("#timeLabel").textContent = `${currentTime.toFixed(1)} / ${duration.toFixed(1)}s`;
  $("#hpLabel").textContent = gameState.hp;
  $("#scoreLabel").textContent = gameState.score;
  $("#resultLabel").textContent = gameState.result;
}

function wrapText(text, maxWidth, font) {
  ctx.font = font;
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 5);
}

function roundedRect(x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function drawBackground(theme, time) {
  const palettes = {
    village: ["#7dd3fc", "#fef3c7", "#4ade80", "#166534"],
    night: ["#111827", "#312e81", "#1e3a5f", "#0f172a"],
    dungeon: ["#1f2937", "#111827", "#374151", "#030712"],
    space: ["#020617", "#312e81", "#164e63", "#020617"],
    sunset: ["#fb923c", "#f472b6", "#7c2d12", "#431407"],
  };
  const [top, middle, ground, dark] = palettes[theme] || palettes.night;
  const gradient = ctx.createLinearGradient(0, 0, 0, 960);
  gradient.addColorStop(0, top);
  gradient.addColorStop(0.62, middle);
  gradient.addColorStop(1, dark);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 540, 960);

  if (theme === "night" || theme === "space") {
    ctx.fillStyle = "rgba(255,255,255,.9)";
    for (let i = 0; i < 70; i++) {
      const x = (i * 83) % 540;
      const y = (i * 137) % 520;
      const twinkle = 1 + Math.sin(time * 2 + i) * 0.7;
      ctx.globalAlpha = 0.35 + (i % 5) / 8;
      ctx.fillRect(x, y, twinkle, twinkle);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fef9c3";
    ctx.beginPath();
    ctx.arc(442, 128, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = top;
    ctx.beginPath();
    ctx.arc(462, 112, 38, 0, Math.PI * 2);
    ctx.fill();
  }

  if (theme === "village" || theme === "sunset") {
    ctx.fillStyle = "rgba(255,255,255,.75)";
    for (const [x, y, scale] of [[80, 130, 1], [330, 90, .75], [450, 190, .6]]) {
      ctx.beginPath();
      ctx.ellipse(x + Math.sin(time * .25 + x) * 8, y, 58 * scale, 24 * scale, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 42 * scale, y + 5, 44 * scale, 20 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(0,0,0,.22)";
    for (const [x, width, height] of [[18, 110, 190], [390, 130, 230]]) {
      ctx.fillRect(x, 610 - height, width, height);
      ctx.beginPath();
      ctx.moveTo(x - 12, 610 - height);
      ctx.lineTo(x + width / 2, 540 - height);
      ctx.lineTo(x + width + 12, 610 - height);
      ctx.closePath();
      ctx.fill();
    }
  }

  if (theme === "dungeon") {
    ctx.strokeStyle = "rgba(255,255,255,.09)";
    ctx.lineWidth = 3;
    for (let y = 80; y < 650; y += 72) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(540, y); ctx.stroke();
      for (let x = (y % 144 ? 40 : 100); x < 540; x += 110) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 72); ctx.stroke();
      }
    }
    for (const x of [58, 482]) {
      const flicker = Math.sin(time * 11 + x) * 5;
      ctx.fillStyle = "#f97316";
      ctx.beginPath(); ctx.ellipse(x, 285 + flicker, 17, 34, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fde68a";
      ctx.beginPath(); ctx.ellipse(x, 292 + flicker, 8, 18, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.ellipse(270, 1010, 430, 390, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.13)";
  ctx.beginPath();
  ctx.ellipse(270, 735, 310, 58, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawCharacter(character, x, y, scale, action, progress, time, active, targetContext = ctx) {
  const previousContext = ctx;
  // The main canvas is the normal path; sprite-sheet export swaps ctx below.
  let draw = targetContext;
  let hop = Math.sin(time * 3 + x) * 4;
  let shake = 0;
  let lean = 0;
  if (active && action === "hop") hop -= Math.sin(progress * Math.PI) * 54;
  if (active && action === "shake") shake = Math.sin(progress * Math.PI * 10) * 7;
  if (active && action === "attack") lean = Math.sin(progress * Math.PI) * 0.22;
  if (active && action === "flee") x += (character.side === "left" ? -1 : 1) * progress * 90;

  draw.save();
  draw.translate(x + shake, y + hop);
  draw.rotate(lean);
  draw.scale(scale, scale);

  draw.fillStyle = "rgba(0,0,0,.28)";
  draw.beginPath(); draw.ellipse(0, 128 - hop / scale, 62, 14, 0, 0, Math.PI * 2); draw.fill();

  // Legs and shoes
  draw.strokeStyle = "#1f2937";
  draw.lineWidth = 17;
  draw.lineCap = "round";
  draw.beginPath(); draw.moveTo(-18, 72); draw.lineTo(-28, 118); draw.stroke();
  draw.beginPath(); draw.moveTo(18, 72); draw.lineTo(30, 118); draw.stroke();
  draw.fillStyle = "#111827";
  draw.beginPath(); draw.ellipse(-34, 124, 24, 10, 0, 0, Math.PI * 2); draw.fill();
  draw.beginPath(); draw.ellipse(36, 124, 24, 10, 0, 0, Math.PI * 2); draw.fill();

  // Body
  draw.fillStyle = character.color || "#7c5cff";
  draw.beginPath(); draw.roundRect(-48, -8, 96, 92, 28); draw.fill();
  draw.fillStyle = "rgba(255,255,255,.22)";
  draw.beginPath(); draw.roundRect(-36, 4, 72, 18, 9); draw.fill();

  // Arms
  draw.strokeStyle = character.color || "#7c5cff";
  draw.lineWidth = 16;
  const armLift = active && (action === "attack" || action === "heal") ? -48 : 22;
  draw.beginPath(); draw.moveTo(-42, 18); draw.lineTo(-72, 48); draw.stroke();
  draw.beginPath(); draw.moveTo(42, 18); draw.lineTo(74, armLift); draw.stroke();
  draw.fillStyle = "#ffd7b3";
  draw.beginPath(); draw.arc(-74, 50, 11, 0, Math.PI * 2); draw.fill();
  draw.beginPath(); draw.arc(76, armLift - 2, 11, 0, Math.PI * 2); draw.fill();

  if (active && action === "attack") {
    draw.strokeStyle = "rgba(255,255,255,.95)";
    draw.lineWidth = 7;
    draw.beginPath(); draw.arc(58, -10, 72, -1.1, .55); draw.stroke();
    draw.strokeStyle = "#fde68a";
    draw.lineWidth = 3;
    draw.beginPath(); draw.arc(58, -10, 84, -1, .45); draw.stroke();
  }
  if (active && action === "heal") {
    draw.fillStyle = "rgba(53,224,161,.9)";
    for (let i = 0; i < 12; i++) {
      const angle = time * 2 + i;
      draw.beginPath();
      draw.arc(Math.cos(angle) * 72, Math.sin(angle) * 48 - 10, 4, 0, Math.PI * 2);
      draw.fill();
    }
  }

  // Head, hair, face
  draw.fillStyle = "#ffd7b3";
  draw.beginPath(); draw.arc(0, -58, 48, 0, Math.PI * 2); draw.fill();
  draw.fillStyle = "#2b211f";
  draw.beginPath(); draw.arc(0, -72, 49, Math.PI, Math.PI * 2); draw.fill();
  draw.fillRect(-49, -76, 98, 18);
  draw.fillStyle = "#111827";
  draw.beginPath(); draw.arc(-17, -54, 5, 0, Math.PI * 2); draw.fill();
  draw.beginPath(); draw.arc(17, -54, 5, 0, Math.PI * 2); draw.fill();
  draw.strokeStyle = "#9a3412";
  draw.lineWidth = 4;
  draw.beginPath();
  if (active && action === "shake") {
    draw.moveTo(-13, -30); draw.lineTo(13, -30);
  } else {
    draw.arc(0, -38, 15, .15 * Math.PI, .85 * Math.PI);
  }
  draw.stroke();
  draw.fillStyle = "rgba(244,114,182,.55)";
  draw.beginPath(); draw.ellipse(-30, -38, 10, 6, 0, 0, Math.PI * 2); draw.fill();
  draw.beginPath(); draw.ellipse(30, -38, 10, 6, 0, 0, Math.PI * 2); draw.fill();

  // Emoji badge and name
  draw.font = "34px system-ui";
  draw.textAlign = "center";
  draw.fillText(character.emoji || "⭐", 0, 48);
  draw.font = "800 21px system-ui";
  draw.fillStyle = "rgba(5,8,20,.72)";
  const nameWidth = Math.max(76, draw.measureText(character.name).width + 28);
  draw.beginPath(); draw.roundRect(-nameWidth / 2, 138, nameWidth, 34, 17); draw.fill();
  draw.fillStyle = "white";
  draw.fillText(character.name, 0, 161);
  draw.restore();
  void previousContext;
}

function draw() {
  const duration = sceneDuration(scene);
  const current = beatAtTime(scene, Math.min(currentTime, Math.max(0, duration - .001)));
  drawBackground(scene.theme, currentTime);

  // Title and game HUD
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(5,8,20,.55)";
  roundedRect(54, 34, 432, 64, 22); ctx.fill();
  ctx.fillStyle = "white";
  ctx.font = "900 30px system-ui";
  ctx.fillText(scene.title.slice(0, 34), 270, 76);
  ctx.font = "800 20px system-ui";
  ctx.textAlign = "left";
  ctx.fillText(`❤️ ${gameState.hp}`, 28, 132);
  ctx.textAlign = "right";
  ctx.fillText(`⭐ ${gameState.score}`, 512, 132);

  const activeId = current?.beat.speaker;
  scene.characters.forEach((character, index) => {
    const x = character.side === "left" ? 150 : 390;
    const y = 610 + (index % 2) * 8;
    drawCharacter(
      character,
      x,
      y,
      character.id === activeId ? 1.08 : .94,
      current?.beat.action || "idle",
      current?.progress || 0,
      currentTime,
      character.id === activeId
    );
  });

  if (current) {
    const speaker = scene.characters.find((character) => character.id === current.beat.speaker);
    const visibleChars = Math.ceil(current.beat.text.length * Math.min(1, current.progress * 1.7));
    const visibleText = current.beat.text.slice(0, Math.max(1, visibleChars));
    const lines = wrapText(visibleText, 430, "800 31px system-ui");
    const boxHeight = 92 + lines.length * 38;
    ctx.fillStyle = "rgba(5,8,20,.88)";
    roundedRect(28, 960 - boxHeight - 54, 484, boxHeight, 24); ctx.fill();
    ctx.strokeStyle = speaker?.color || "#7c5cff";
    ctx.lineWidth = 4;
    roundedRect(28, 960 - boxHeight - 54, 484, boxHeight, 24); ctx.stroke();
    ctx.textAlign = "left";
    ctx.fillStyle = speaker?.color || "#fff";
    ctx.font = "900 22px system-ui";
    ctx.fillText(`${speaker?.emoji || ""} ${speaker?.name || ""}`, 54, 960 - boxHeight - 12);
    ctx.fillStyle = "white";
    ctx.font = "800 31px system-ui";
    lines.forEach((line, index) => {
      ctx.fillText(line, 54, 960 - boxHeight + 34 + index * 38);
    });
  }

  // Progress
  ctx.fillStyle = "rgba(255,255,255,.25)";
  roundedRect(28, 928, 484, 8, 4); ctx.fill();
  ctx.fillStyle = "#00d4ff";
  roundedRect(28, 928, 484 * (duration ? currentTime / duration : 0), 8, 4); ctx.fill();
  updateTransport();
}

function showChoices(beat, beatIndex) {
  waitingForChoice = beatIndex;
  playing = false;
  const overlay = $("#choiceOverlay");
  overlay.innerHTML = beat.choices
    .map((choice, index) => `<button type="button" data-choice-index="${index}">${index + 1}. ${escapeHtml(choice.label)}</button>`)
    .join("");
  overlay.hidden = false;
  overlay.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => choose(Number(button.dataset.choiceIndex)));
  });
  updateTransport();
  if (recording) {
    window.setTimeout(() => {
      if (waitingForChoice === beatIndex) choose(0);
    }, 850);
  }
}

function choose(choiceIndex) {
  if (waitingForChoice === null) return;
  const beat = scene.beats[waitingForChoice];
  const choice = beat.choices?.[choiceIndex];
  if (!choice) return;
  gameState = applyChoice(gameState, choice);
  answeredChoices.add(waitingForChoice);
  waitingForChoice = null;
  $("#choiceOverlay").hidden = true;
  playing = true;
  draw();
}

function tick(now) {
  const delta = Math.min(.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (playing && waitingForChoice === null) {
    currentTime += delta;
    const duration = sceneDuration(scene);
    const current = beatAtTime(scene, currentTime);
    if (
      current?.beat.choices &&
      current.progress >= .72 &&
      !answeredChoices.has(current.index)
    ) {
      showChoices(current.beat, current.index);
    }
    if (currentTime >= duration) {
      currentTime = duration;
      playing = false;
      if (recording) finishRecording();
    }
    draw();
  }
  requestAnimationFrame(tick);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slugify(value) {
  return String(value || "shortscene")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "shortscene";
}

function setStatus(message) {
  $("#exportStatus").textContent = message;
}

function exportJson() {
  downloadBlob(
    new Blob([JSON.stringify(scene, null, 2) + "\n"], { type: "application/json" }),
    `${slugify(scene.title)}.shortscene.json`
  );
  setStatus("Scene JSON downloaded.");
}

function exportPoster() {
  draw();
  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${slugify(scene.title)}-poster.png`);
    setStatus("Poster PNG downloaded.");
  }, "image/png");
}

function exportSprites() {
  const sheet = document.createElement("canvas");
  sheet.width = 1024;
  sheet.height = 384;
  const sheetCtx = sheet.getContext("2d");
  sheetCtx.fillStyle = "#111827";
  sheetCtx.fillRect(0, 0, sheet.width, sheet.height);
  const poses = ["idle", "hop", "attack", "heal"];
  scene.characters.slice(0, 2).forEach((character, row) => {
    poses.forEach((action, column) => {
      drawCharacter(
        character,
        128 + column * 256,
        92 + row * 160,
        .62,
        action,
        .55,
        1,
        true,
        sheetCtx
      );
    });
  });
  sheet.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${slugify(scene.title)}-sprites.png`);
    setStatus("Character sprite sheet downloaded.");
  }, "image/png");
}

function standaloneHtml() {
  const data = JSON.stringify(scene).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(scene.title)} — ShortScene</title>
<style>body{margin:0;background:#0b1020;color:white;font-family:system-ui;display:grid;place-items:center;min-height:100vh}main{width:min(430px,100vw)}canvas{width:100%;aspect-ratio:9/16;display:block;background:#111827}button{width:100%;padding:1rem;border:0;background:#7c5cff;color:white;font-weight:800;font-size:1rem}.choices{display:grid;gap:.5rem;padding:.7rem}.choices button{border-radius:12px;background:#1c2442}</style></head>
<body><main><canvas id="c" width="540" height="960"></canvas><div class="choices" id="choices"></div><button id="play">▶ Play</button></main>
<script>
const scene=${data};const c=document.getElementById('c'),x=c.getContext('2d');let t=0,playing=false,last=performance.now(),hp=100,score=0,answered=new Set(),waiting=null;
const duration=scene.beats.reduce((a,b)=>a+b.duration,0);
function beatAt(s){let cur=0;for(let i=0;i<scene.beats.length;i++){const b=scene.beats[i];if(s<cur+b.duration||i===scene.beats.length-1)return{b,i,p:Math.max(0,Math.min(1,(s-cur)/b.duration))};cur+=b.duration}}
function wrap(text){const words=text.split(/\\s+/),lines=[];let line='';x.font='800 31px system-ui';for(const w of words){const test=line?line+' '+w:w;if(x.measureText(test).width>430&&line){lines.push(line);line=w}else line=test}if(line)lines.push(line);return lines}
function draw(){const cur=beatAt(Math.min(t,duration-.001));const g=x.createLinearGradient(0,0,0,960);g.addColorStop(0,'#111827');g.addColorStop(.65,'#312e81');g.addColorStop(1,'#0f172a');x.fillStyle=g;x.fillRect(0,0,540,960);x.fillStyle='#1e3a5f';x.beginPath();x.ellipse(270,1010,430,390,0,Math.PI,Math.PI*2);x.fill();x.textAlign='center';x.fillStyle='white';x.font='900 30px system-ui';x.fillText(scene.title.slice(0,34),270,72);x.font='800 20px system-ui';x.textAlign='left';x.fillText('❤️ '+hp,28,122);x.textAlign='right';x.fillText('⭐ '+score,512,122);
scene.characters.forEach(ch=>{const px=ch.side==='left'?150:390,py=610+Math.sin(t*3+px)*4;x.fillStyle='rgba(0,0,0,.3)';x.beginPath();x.ellipse(px,742,62,14,0,0,Math.PI*2);x.fill();x.fillStyle=ch.color;x.beginPath();x.roundRect(px-48,py-8,96,92,28);x.fill();x.fillStyle='#ffd7b3';x.beginPath();x.arc(px,py-58,48,0,Math.PI*2);x.fill();x.fillStyle='#2b211f';x.beginPath();x.arc(px,py-72,49,Math.PI,Math.PI*2);x.fill();x.font='34px system-ui';x.textAlign='center';x.fillText(ch.emoji,px,py+48);x.font='800 21px system-ui';x.fillStyle='white';x.fillText(ch.name,px,py+150)});
if(cur){const sp=scene.characters.find(ch=>ch.id===cur.b.speaker),lines=wrap(cur.b.text),h=92+lines.length*38;x.fillStyle='rgba(5,8,20,.9)';x.beginPath();x.roundRect(28,960-h-54,484,h,24);x.fill();x.strokeStyle=sp.color;x.lineWidth=4;x.stroke();x.textAlign='left';x.fillStyle=sp.color;x.font='900 22px system-ui';x.fillText(sp.emoji+' '+sp.name,54,960-h-12);x.fillStyle='white';x.font='800 31px system-ui';lines.forEach((line,i)=>x.fillText(line,54,960-h+34+i*38))}
x.fillStyle='rgba(255,255,255,.25)';x.fillRect(28,928,484,8);x.fillStyle='#00d4ff';x.fillRect(28,928,484*t/duration,8)}
function showChoices(cur){waiting=cur.i;playing=false;document.getElementById('play').textContent='▶ Play';const box=document.getElementById('choices');box.innerHTML='';cur.b.choices.forEach((choice,i)=>{const b=document.createElement('button');b.textContent=(i+1)+'. '+choice.label;b.onclick=()=>{hp=Math.max(0,Math.min(100,hp+(choice.hp||0)));score=Math.max(0,score+(choice.score||0));answered.add(waiting);waiting=null;box.innerHTML='';playing=true;document.getElementById('play').textContent='⏸ Pause'};box.appendChild(b)})}
function tick(now){const d=Math.min(.05,(now-last)/1000);last=now;if(playing&&waiting===null){t+=d;const cur=beatAt(t);if(cur.b.choices&&cur.p>=.72&&!answered.has(cur.i))showChoices(cur);if(t>=duration){t=duration;playing=false;document.getElementById('play').textContent='↺ Replay'}draw()}requestAnimationFrame(tick)}
document.getElementById('play').onclick=e=>{if(t>=duration){t=0;hp=100;score=0;answered.clear()}playing=!playing;e.target.textContent=playing?'⏸ Pause':'▶ Play'};draw();requestAnimationFrame(tick);
<\/script></body></html>`;
}

function exportHtml() {
  downloadBlob(
    new Blob([standaloneHtml()], { type: "text/html" }),
    `${slugify(scene.title)}-playable.html`
  );
  setStatus("Playable HTML game downloaded. It works offline in a browser.");
}

function finishRecording() {
  if (!recording) return;
  const active = recording;
  recording = null;
  active.recorder.stop();
}

function exportVideo() {
  if (!canvas.captureStream || typeof MediaRecorder === "undefined") {
    setStatus("This browser does not support canvas video recording. Try Chrome or Edge.");
    return;
  }
  resetPlayback();
  const stream = canvas.captureStream(30);
  const mimeType = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ].find((type) => MediaRecorder.isTypeSupported(type));
  const chunks = [];
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  recording = { recorder, chunks };
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size) chunks.push(event.data);
  });
  recorder.addEventListener("stop", () => {
    downloadBlob(
      new Blob(chunks, { type: mimeType || "video/webm" }),
      `${slugify(scene.title)}.webm`
    );
    setStatus("WebM short downloaded. Choices auto-selected the first option during recording.");
    renderValidation();
  });
  recorder.start(250);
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
  scene = cloneScene(TEMPLATES[event.target.value]);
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
  saveScene();
  renderEditor();
});
$("#playPause").addEventListener("click", () => {
  if (currentTime >= sceneDuration(scene)) resetPlayback();
  playing = !playing;
  updateTransport();
});
$("#heroPlay").addEventListener("click", () => {
  document.querySelector("#studio").scrollIntoView({ behavior: "smooth" });
  if (currentTime >= sceneDuration(scene)) resetPlayback();
  playing = true;
  updateTransport();
});
$("#restart").addEventListener("click", resetPlayback);
$("#scrub").addEventListener("input", (event) => {
  currentTime = (Number(event.target.value) / 1000) * sceneDuration(scene);
  waitingForChoice = null;
  $("#choiceOverlay").hidden = true;
  draw();
});
$("#exportJson").addEventListener("click", exportJson);
$("#exportHtml").addEventListener("click", exportHtml);
$("#exportPoster").addEventListener("click", exportPoster);
$("#exportSprites").addEventListener("click", exportSprites);
$("#exportVideo").addEventListener("click", exportVideo);
$("#importJson").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    const errors = validateScene(imported);
    if (errors.length) throw new Error(errors.join(" "));
    scene = imported;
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
  } else if (waitingForChoice !== null && ["1", "2"].includes(event.key)) {
    choose(Number(event.key) - 1);
  }
});

renderEditor();
resetPlayback();
requestAnimationFrame(tick);
