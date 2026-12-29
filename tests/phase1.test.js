import test from "node:test";
import assert from "node:assert/strict";
import { validateScene } from "../src/scene.js";
import {
  cameraTransform,
  drawScene,
  drawVfx,
  motionTransform,
} from "../src/render.js";
import {
  VIDEO_EXPORT,
  buildStandaloneHtml,
  pickVideoMime,
  videoFormatSupport,
} from "../src/export.js";
import { STRINGS, translate } from "../src/i18n.js";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const WEBP = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";

function phase1Scene() {
  return {
    title: "Ảnh riêng",
    theme: "village",
    backgroundImage: WEBP,
    characters: [
      {
        id: "mit",
        name: "Mít",
        emoji: "🧢",
        color: "#14b8a6",
        side: "left",
        image: PNG,
        imageScale: 1.4,
        flip: true,
        offsetX: 24,
        offsetY: -12,
      },
      { id: "ban", name: "Bạn", emoji: "⭐", color: "#f59e0b", side: "right" },
    ],
    beats: [
      {
        id: "mo",
        speaker: "mit",
        text: "Mình vào khung hình đây!",
        action: "hop",
        duration: 2,
        motion: "enter-left",
        motionDuration: 1.2,
        camera: "zoom-in",
        lighting: "sunset",
        vfx: "rain",
      },
      {
        id: "ket",
        speaker: "ban",
        text: "Đẹp đấy!",
        action: "heal",
        duration: 2,
        motion: "fade-in",
        camera: "pan-right",
        lighting: "night",
        vfx: "sparks",
        backgroundImage: PNG,
      },
    ],
  };
}

function fakeContext() {
  const calls = { drawImage: [], fillRect: 0, stroke: 0, arc: 0, scale: [], translate: [] };
  const gradient = { addColorStop() {} };
  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "",
    font: "",
    textAlign: "",
    globalAlpha: 1,
    createLinearGradient: () => gradient,
    measureText: (text) => ({ width: String(text).length * 10 }),
    fillText() {},
    fillRect() { calls.fillRect += 1; },
    drawImage(...args) { calls.drawImage.push(args); },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() { calls.arc += 1; },
    ellipse() {},
    roundRect() {},
    fill() {},
    stroke() { calls.stroke += 1; },
    save() {},
    restore() {},
    translate(x, y) { calls.translate.push([x, y]); },
    rotate() {},
    scale(x, y) { calls.scale.push([x, y]); },
  };
}

class FakeImage {
  constructor() {
    this.complete = true;
    this.naturalWidth = 240;
    this.naturalHeight = 360;
  }
  set src(value) {
    this.currentSrc = value;
  }
}

test("phase 1 scene fields validate, old scenes still pass", () => {
  assert.deepEqual(validateScene(phase1Scene()), []);

  const broken = phase1Scene();
  broken.characters[0].image = "https://example.com/mit.png";
  broken.characters[0].imageScale = 9;
  broken.characters[0].flip = "yes";
  broken.beats[0].motion = "teleport";
  broken.beats[0].camera = "drone";
  broken.beats[0].lighting = "neon";
  broken.beats[0].vfx = "explosion";
  broken.beats[0].motionDuration = 0;
  broken.backgroundImage = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
  const errors = validateScene(broken);
  for (const fragment of [
    "Character 1 image",
    "imageScale",
    "flip",
    "motion must be one of",
    "camera must be one of",
    "lighting must be one of",
    "vfx must be one of",
    "motionDuration",
    "Scene background image",
  ]) {
    assert.ok(errors.some((error) => error.includes(fragment)), fragment);
  }
});

test("motion and camera presets are deterministic", () => {
  assert.ok(motionTransform("enter-left", 0).dx < -300);
  assert.equal(motionTransform("enter-left", 1).dx, 0);
  assert.equal(motionTransform("fade-in", 0).alpha, 0);
  assert.equal(motionTransform("fade-in", 1).alpha, 1);
  assert.ok(motionTransform("zoom-in", 0).scale < motionTransform("zoom-in", 1).scale);
  assert.ok(cameraTransform("zoom-in", 1, 0).scale > cameraTransform("zoom-in", 0, 0).scale);
  assert.ok(cameraTransform("pan-left", 0, 0).dx > cameraTransform("pan-left", 1, 0).dx);
  assert.deepEqual(cameraTransform("shake", 0.5, 2), cameraTransform("shake", 0.5, 2));
});

test("renderer draws custom background, flipped character image, lighting and rain", () => {
  globalThis.Image = FakeImage;
  try {
    const ctx = fakeContext();
    drawScene(ctx, phase1Scene(), {
      beatIndex: 0,
      beatTime: 0.6,
      time: 1.25,
      hp: 100,
      score: 0,
      progress: 0.25,
    });
    // Background cover + character contain.
    assert.ok(ctx.calls.drawImage.length >= 2, `drawImage calls: ${ctx.calls.drawImage.length}`);
    // Flip uses a negative x scale somewhere in the transform stack.
    assert.ok(ctx.calls.scale.some(([x]) => x === -1));
    // Rain strokes + lighting overlay rects.
    assert.ok(ctx.calls.stroke >= 70);
    assert.ok(ctx.calls.fillRect >= 3);

    const flashCtx = fakeContext();
    drawVfx(flashCtx, "flash", 0, 0);
    assert.ok(flashCtx.calls.fillRect >= 1);
    const snowCtx = fakeContext();
    drawVfx(snowCtx, "snow", 3, 0.5);
    assert.ok(snowCtx.calls.arc >= 80);
  } finally {
    delete globalThis.Image;
  }
});

test("standalone HTML embeds custom images and phase 1 effects", () => {
  const html = buildStandaloneHtml(phase1Scene());
  assert.ok(html.includes('<html lang="vi">'));
  assert.ok(html.includes(PNG));
  assert.ok(html.includes(WEBP));
  assert.ok(html.includes('"motion":"enter-left"'));
  assert.ok(html.includes('"camera":"zoom-in"'));
  assert.ok(html.includes('"lighting":"sunset"'));
  assert.ok(html.includes('"vfx":"rain"'));
  for (const name of [
    "assetImage",
    "preloadSceneAssets",
    "drawImageCover",
    "drawImageContain",
    "motionTransform",
    "cameraTransform",
    "drawLighting",
    "drawVfx",
  ]) {
    assert.ok(html.includes(`function ${name}`), `missing ${name}`);
  }
  assert.ok(html.includes("const IMAGE_CACHE = {};"));
});

test("video export targets 1080x1920 and picks MP4/WebM by browser support", () => {
  assert.deepEqual(VIDEO_EXPORT, { width: 1080, height: 1920, fps: 60 });
  const mp4Browser = (type) => type.startsWith("video/mp4");
  const webmBrowser = (type) => type.startsWith("video/webm");
  assert.ok(pickVideoMime("mp4", mp4Browser).startsWith("video/mp4"));
  assert.equal(pickVideoMime("mp4", webmBrowser), null);
  assert.ok(pickVideoMime("webm", webmBrowser).startsWith("video/webm"));
  assert.equal(pickVideoMime("webm", null), null);
  assert.deepEqual(
    videoFormatSupport({ isTypeSupported: webmBrowser }),
    { webm: true, mp4: false }
  );
  assert.deepEqual(videoFormatSupport(undefined), { webm: false, mp4: false });
});

test("Vietnamese is the default UI language and English mirrors it", () => {
  assert.equal(translate("vi", "exportWebm").includes("1080×1920"), true);
  assert.equal(translate("xx", "characters"), "Nhân vật");
  assert.deepEqual(Object.keys(STRINGS.en).sort(), Object.keys(STRINGS.vi).sort());
});
