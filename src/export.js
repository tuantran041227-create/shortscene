/**
 * Exporters for ShortScene: scene JSON, standalone playable HTML,
 * poster PNG, sprite sheet and WebM recording.
 *
 * The standalone HTML embeds the exact same renderer functions the
 * studio preview uses (serialized from src/render.js) plus the scene
 * logic from src/scene.js, so the exported game keeps the scene theme,
 * character action animation, on-canvas choices, choice results and
 * `next` branching instead of a reduced re-implementation.
 */

import {
  applyChoice,
  beatStartTime,
  nextBeatIndex,
  sceneDuration,
} from "./scene.js";
import {
  THEME_PALETTES,
  choiceButtonRects,
  drawBackground,
  drawCharacter,
  drawChoiceOverlay,
  drawResultOverlay,
  drawScene,
  roundedRectPath,
  wrapText,
} from "./render.js";

export function slugify(value) {
  return (
    String(value || "shortscene")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "shortscene"
  );
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportSceneJson(scene) {
  downloadBlob(
    new Blob([JSON.stringify(scene, null, 2) + "\n"], { type: "application/json" }),
    `${slugify(scene.title)}.shortscene.json`
  );
}

export function exportPosterPng(canvas, scene) {
  canvas.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${slugify(scene.title)}-poster.png`);
  }, "image/png");
}

export function exportSpriteSheet(scene) {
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
        sheetCtx,
        character,
        128 + column * 256,
        92 + row * 160,
        0.62,
        action,
        0.55,
        1,
        true
      );
    });
  });
  sheet.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${slugify(scene.title)}-sprites.png`);
  }, "image/png");
}

/**
 * Player bootstrap for the standalone HTML file. This function is
 * serialized into the exported file, where `scene`, the scene-logic
 * helpers and the renderer functions are defined as globals with the
 * same names. It must not close over anything from this module.
 */
function standalonePlayerMain() {
  const canvas = document.getElementById("stage");
  const ctx = canvas.getContext("2d");
  const playButton = document.getElementById("play");
  const totalDuration = sceneDuration(scene);

  let beatIndex = 0;
  let beatElapsed = 0;
  let animationTime = 0;
  let playing = false;
  let ended = false;
  let waitingForChoice = false;
  let answeredThisVisit = false;
  let hp = 100;
  let score = 0;
  let resultOverlay = null;
  let lastFrame = performance.now();

  function currentBeat() {
    return scene.beats[beatIndex];
  }

  function overlay() {
    if (waitingForChoice && currentBeat()?.choices) {
      return { type: "choices", choices: currentBeat().choices, selectedIndex: -1 };
    }
    if (resultOverlay && performance.now() < resultOverlay.expiresAt) {
      return { type: "result", label: resultOverlay.label, text: resultOverlay.text };
    }
    return null;
  }

  function draw() {
    const linearTime = beatStartTime(scene, beatIndex) + beatElapsed;
    drawScene(ctx, scene, {
      beatIndex,
      beatTime: beatElapsed,
      time: animationTime,
      hp,
      score,
      progress: totalDuration ? linearTime / totalDuration : 0,
      overlay: overlay(),
    });
  }

  function syncButton() {
    playButton.textContent = ended
      ? "↺ Replay"
      : playing
        ? "⏸ Pause"
        : "▶ Play";
  }

  function enterBeat(index) {
    beatIndex = index;
    beatElapsed = 0;
    answeredThisVisit = false;
    waitingForChoice = false;
  }

  function advance(choice) {
    const next = nextBeatIndex(scene, beatIndex, choice);
    if (next === null) {
      ended = true;
      playing = false;
      beatElapsed = Number(currentBeat()?.duration || 0);
    } else {
      enterBeat(next);
    }
    syncButton();
    draw();
  }

  function choose(choiceIndex) {
    if (!waitingForChoice) return false;
    const choice = currentBeat()?.choices?.[choiceIndex];
    if (!choice) return false;
    const nextState = applyChoice({ hp, score }, choice);
    hp = nextState.hp;
    score = nextState.score;
    resultOverlay = {
      label: choice.label,
      text: choice.result,
      expiresAt: performance.now() + 2400,
    };
    answeredThisVisit = true;
    waitingForChoice = false;
    playing = true;
    advance(choice);
    return true;
  }

  function restart() {
    hp = 100;
    score = 0;
    ended = false;
    resultOverlay = null;
    enterBeat(0);
    syncButton();
    draw();
  }

  function play() {
    if (ended) restart();
    if (!waitingForChoice) playing = true;
    syncButton();
    draw();
  }

  function pause() {
    playing = false;
    syncButton();
    draw();
  }

  function tick(now) {
    const delta = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    if (playing && !waitingForChoice && !ended) {
      animationTime += delta;
      beatElapsed += delta;
      const beat = currentBeat();
      const duration = Number(beat?.duration || 0);
      if (
        beat?.choices &&
        !answeredThisVisit &&
        beatElapsed >= duration * 0.72
      ) {
        waitingForChoice = true;
        playing = false;
        syncButton();
      } else if (beatElapsed >= duration) {
        advance(undefined);
      }
    } else if (waitingForChoice || overlay()) {
      animationTime += delta;
    }
    draw();
    requestAnimationFrame(tick);
  }

  playButton.addEventListener("click", () => {
    if (playing) pause();
    else play();
  });
  canvas.addEventListener("click", (event) => {
    if (!waitingForChoice || !currentBeat()?.choices) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    const rects = choiceButtonRects(currentBeat().choices.length);
    const index = rects.findIndex(
      (button) =>
        x >= button.x &&
        x <= button.x + button.width &&
        y >= button.y &&
        y <= button.y + button.height
    );
    if (index >= 0) choose(index);
  });
  document.addEventListener("keydown", (event) => {
    if (event.code === "Space") {
      event.preventDefault();
      if (playing) pause();
      else play();
    } else if (event.key.toLowerCase() === "r") {
      restart();
    } else if (waitingForChoice && ["1", "2"].includes(event.key)) {
      choose(Number(event.key) - 1);
    }
  });

  globalThis.ShortScenePlayer = {
    play,
    pause,
    restart,
    choose,
    getState() {
      return {
        beatIndex,
        beatId: currentBeat()?.id || null,
        beatElapsed,
        playing,
        ended,
        waitingForChoice,
        hp,
        score,
        overlay: overlay(),
      };
    },
  };

  syncButton();
  draw();
  requestAnimationFrame(tick);
}

function serializedSource() {
  const functions = [
    // Scene logic (src/scene.js)
    sceneDuration,
    beatStartTime,
    nextBeatIndex,
    applyChoice,
    // Renderer (src/render.js) — the same code the studio preview runs
    wrapText,
    roundedRectPath,
    choiceButtonRects,
    drawBackground,
    drawCharacter,
    drawChoiceOverlay,
    drawResultOverlay,
    drawScene,
  ];
  return [
    `const THEME_PALETTES = ${JSON.stringify(THEME_PALETTES)};`,
    ...functions.map((fn) => fn.toString()),
  ]
    .join("\n\n")
    .replaceAll("</script", "<\\/script");
}

export function buildStandaloneHtml(scene) {
  const data = JSON.stringify(scene).replaceAll("<", "\\u003c");
  const player = `${standalonePlayerMain.toString()}\nstandalonePlayerMain();`.replaceAll(
    "</script",
    "<\\/script"
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(scene.title)} — ShortScene</title>
<style>
  body{margin:0;background:#0b1020;color:#fff;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}
  main{width:min(430px,100vw)}
  canvas{width:100%;aspect-ratio:9/16;display:block;background:#111827;cursor:pointer}
  button{width:100%;padding:1rem;border:0;background:#7c5cff;color:#fff;font-weight:800;font-size:1rem;cursor:pointer}
  p{margin:.6rem 0 0;text-align:center;color:#aab3d6;font-size:.9rem}
</style>
</head>
<body>
<main>
  <canvas id="stage" width="540" height="960" aria-label="Playable ShortScene cutscene"></canvas>
  <button id="play" type="button">▶ Play</button>
  <p>Click a choice on the stage, or press 1 / 2. Space plays/pauses, R restarts.</p>
</main>
<script>
const scene = ${data};
${serializedSource()}

${player}
</script>
</body>
</html>
`;
}

export function exportStandaloneHtml(scene) {
  downloadBlob(
    new Blob([buildStandaloneHtml(scene)], { type: "text/html" }),
    `${slugify(scene.title)}-playable.html`
  );
}

/**
 * Start recording the stage canvas to WebM. The caller drives playback
 * (including auto-choosing during recording) and calls the returned
 * stop function when the scene ends. Returns null when the browser
 * cannot record canvas video.
 */
export function recordWebm(canvas, filename, { onStatus, onDone } = {}) {
  if (!canvas.captureStream || typeof MediaRecorder === "undefined") {
    onStatus?.("This browser does not support canvas video recording. Try Chrome or Edge.");
    return null;
  }
  const stream = canvas.captureStream(30);
  const mimeType = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ].find((type) => MediaRecorder.isTypeSupported(type));
  const chunks = [];
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size) chunks.push(event.data);
  });
  recorder.addEventListener("stop", () => {
    downloadBlob(new Blob(chunks, { type: mimeType || "video/webm" }), filename);
    onDone?.();
  });
  recorder.start(250);
  let stopped = false;
  return function stopRecording() {
    if (stopped) return;
    stopped = true;
    if (recorder.state !== "inactive") recorder.stop();
  };
}
