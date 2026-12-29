/**
 * Shared canvas renderer for ShortScene.
 *
 * The studio preview, the WebM recording and the standalone HTML export
 * all draw through drawScene(), so what you preview is what you ship:
 * same theme, same character action animation, and choice buttons plus
 * the choice result are painted on the canvas itself (not in DOM
 * overlays), which means recorded video shows them too.
 *
 * This module has no imports and every function is self-contained.
 * src/export.js serializes these functions into the standalone HTML
 * file, so keep them free of closures over module state other than
 * THEME_PALETTES and IMAGE_CACHE (both re-declared by the exporter).
 */

export const THEME_PALETTES = {
  village: ["#7dd3fc", "#fef3c7", "#4ade80", "#166534"],
  night: ["#111827", "#312e81", "#1e3a5f", "#0f172a"],
  dungeon: ["#1f2937", "#111827", "#374151", "#030712"],
  space: ["#020617", "#312e81", "#164e63", "#020617"],
  sunset: ["#fb923c", "#f472b6", "#7c2d12", "#431407"],
};

export const IMAGE_CACHE = {};

/** Load (and cache) an embedded data-URL image for canvas drawing. */
export function assetImage(src, onLoad) {
  if (!src || typeof Image === "undefined") return null;
  let entry = IMAGE_CACHE[src];
  if (!entry) {
    const image = new Image();
    entry = { image, loaded: false, failed: false, callbacks: [] };
    IMAGE_CACHE[src] = entry;
    image.onload = () => {
      entry.loaded = true;
      entry.callbacks.splice(0).forEach((callback) => callback());
    };
    image.onerror = () => { entry.failed = true; };
    image.src = src;
    if (image.complete && image.naturalWidth) entry.loaded = true;
  }
  if (onLoad && !entry.loaded && !entry.failed) entry.callbacks.push(onLoad);
  return entry.image;
}

export function preloadSceneAssets(scene, onLoad) {
  const sources = [scene?.backgroundImage];
  for (const character of scene?.characters || []) sources.push(character.image);
  for (const beat of scene?.beats || []) sources.push(beat.backgroundImage);
  [...new Set(sources.filter(Boolean))].forEach((src) => assetImage(src, onLoad));
}

function imageReady(image) {
  return Boolean(image && image.complete !== false && image.naturalWidth > 0 && image.naturalHeight > 0);
}

/** Draw an image covering a box (backgrounds). Returns false until loaded. */
export function drawImageCover(ctx, src, x, y, width, height, onLoad) {
  const image = assetImage(src, onLoad);
  if (!imageReady(image)) return false;
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  ctx.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
  return true;
}

/** Draw an image contained in a box (characters), optionally flipped. */
export function drawImageContain(ctx, src, x, y, width, height, flip, onLoad) {
  const image = assetImage(src, onLoad);
  if (!imageReady(image)) return false;
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  ctx.save();
  if (flip) {
    ctx.translate(x + width / 2, 0);
    ctx.scale(-1, 1);
    ctx.translate(-(x + width / 2), 0);
  }
  ctx.drawImage(image, x + (width - drawWidth) / 2, y + height - drawHeight, drawWidth, drawHeight);
  ctx.restore();
  return true;
}

/** Timeline motion preset for the speaking character. */
export function motionTransform(motion, progress) {
  const p = Math.max(0, Math.min(1, progress || 0));
  const eased = 1 - Math.pow(1 - p, 3);
  switch (motion) {
    case "enter-left": return { dx: 360 * (eased - 1), dy: 0, scale: 1, alpha: 1 };
    case "enter-right": return { dx: 360 * (1 - eased), dy: 0, scale: 1, alpha: 1 };
    case "hop": return { dx: 0, dy: -Math.abs(Math.sin(p * Math.PI * 2)) * 46, scale: 1, alpha: 1 };
    case "shake": return { dx: Math.sin(p * Math.PI * 12) * 10 * (1 - p), dy: 0, scale: 1, alpha: 1 };
    case "zoom-in": return { dx: 0, dy: 0, scale: 0.55 + 0.45 * eased, alpha: 1 };
    case "fade-in": return { dx: 0, dy: 18 * (1 - eased), scale: 1, alpha: eased };
    default: return { dx: 0, dy: 0, scale: 1, alpha: 1 };
  }
}

/** Camera move applied to the world layer (not HUD/dialogue). */
export function cameraTransform(camera, progress, time) {
  const p = Math.max(0, Math.min(1, progress || 0));
  switch (camera) {
    case "pan-left": return { dx: 34 - 68 * p, dy: 0, scale: 1.08 };
    case "pan-right": return { dx: -34 + 68 * p, dy: 0, scale: 1.08 };
    case "zoom-in": return { dx: 0, dy: 0, scale: 1 + 0.14 * p };
    case "zoom-out": return { dx: 0, dy: 0, scale: 1.14 - 0.14 * p };
    case "shake": return { dx: Math.sin((time || 0) * 34) * 6, dy: Math.cos((time || 0) * 29) * 4, scale: 1.04 };
    default: return { dx: 0, dy: 0, scale: 1 };
  }
}

export function drawLighting(ctx, lighting, progress) {
  if (!lighting || lighting === "none") return;
  const styles = {
    day: "rgba(255,244,190,.16)",
    sunset: "rgba(255,110,45,.28)",
    night: "rgba(20,35,110,.34)",
    dark: "rgba(0,0,0,.52)",
  };
  ctx.save();
  ctx.fillStyle = styles[lighting] || "rgba(0,0,0,0)";
  ctx.fillRect(0, 0, 540, 960);
  if (lighting === "sunset" || lighting === "day") {
    const gradient = ctx.createLinearGradient(0, 0, 0, 960);
    gradient.addColorStop(0, lighting === "day" ? "rgba(255,255,255,.20)" : "rgba(255,190,80,.24)");
    gradient.addColorStop(1, "rgba(0,0,0,.08)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 540, 960);
  }
  ctx.restore();
  void progress;
}

/** Deterministic particles: same time always draws the same frame. */
export function drawVfx(ctx, vfx, time, progress) {
  if (!vfx || vfx === "none") return;
  const t = time || 0;
  ctx.save();
  if (vfx === "rain") {
    ctx.strokeStyle = "rgba(170,220,255,.65)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 70; i++) {
      const x = ((i * 73 + t * 180) % 580) - 20;
      const y = (i * 137 + t * 620) % 980;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 7, y + 24); ctx.stroke();
    }
  } else if (vfx === "snow") {
    ctx.fillStyle = "rgba(255,255,255,.9)";
    for (let i = 0; i < 80; i++) {
      const x = (i * 67 + Math.sin(t + i) * 18 + 540) % 540;
      const y = (i * 113 + t * 70) % 960;
      ctx.beginPath(); ctx.arc(x, y, 2 + (i % 4), 0, Math.PI * 2); ctx.fill();
    }
  } else if (vfx === "sparks") {
    for (let i = 0; i < 46; i++) {
      const cycle = (t * 0.7 + i / 46) % 1;
      const x = 270 + Math.cos(i * 2.4) * (40 + cycle * 210);
      const y = 620 - cycle * 360 + Math.sin(i * 3.1) * 24;
      ctx.globalAlpha = 1 - cycle;
      ctx.fillStyle = i % 3 ? "#fde68a" : "#fb923c";
      ctx.beginPath(); ctx.arc(x, y, 3.5 - cycle * 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (vfx === "flash") {
    const p = Math.max(0, Math.min(1, progress || 0));
    ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 0.85 * (1 - p * 2.4)).toFixed(3)})`;
    ctx.fillRect(0, 0, 540, 960);
  }
  ctx.restore();
}

export function wrapText(ctx, text, maxWidth, font, maxLines = 5) {
  ctx.font = font;
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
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
  return lines.slice(0, maxLines);
}

export function roundedRectPath(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

/**
 * Deterministic on-canvas choice button layout (540x960 stage).
 * The app and the standalone player use the same rectangles for
 * click hit-testing that drawChoiceOverlay() paints.
 */
export function choiceButtonRects(count) {
  const rects = [];
  for (let index = 0; index < count; index += 1) {
    rects.push({ x: 52, y: 252 + index * 76, width: 436, height: 64 });
  }
  return rects;
}

export function drawBackground(ctx, theme, time, backgroundImage, onAssetLoad) {
  const [top, middle, ground, dark] =
    THEME_PALETTES[theme] || THEME_PALETTES.night;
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
    for (const [x, y, scale] of [[80, 130, 1], [330, 90, 0.75], [450, 190, 0.6]]) {
      ctx.beginPath();
      ctx.ellipse(x + Math.sin(time * 0.25 + x) * 8, y, 58 * scale, 24 * scale, 0, 0, Math.PI * 2);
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

  // A custom background covers the themed one once it has loaded;
  // until then the theme stays as a graceful fallback.
  if (backgroundImage) drawImageCover(ctx, backgroundImage, 0, 0, 540, 960, onAssetLoad);
}

/** Simple open mouth for approximate lip-sync (open: 0..1). */
export function drawMouth(ctx, x, y, open, width = 30) {
  const amount = Math.max(0, Math.min(1, Number(open || 0)));
  ctx.save();
  ctx.fillStyle = "#7f1d2d";
  ctx.beginPath();
  ctx.ellipse(x, y, width / 2, 3 + amount * width * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  if (amount > 0.35) {
    ctx.fillStyle = "#fda4af";
    ctx.beginPath();
    ctx.ellipse(x, y + amount * width * 0.16, width * 0.28, amount * width * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = "rgba(90,20,30,.85)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(x, y, width / 2, 3 + amount * width * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawCharacter(ctx, character, x, y, scale, action, progress, time, active, transform = {}) {
  let hop = Math.sin(time * 3 + x) * 4;
  let shake = 0;
  let lean = 0;
  if (active && action === "hop") hop -= Math.sin(progress * Math.PI) * 54;
  if (active && action === "shake") shake = Math.sin(progress * Math.PI * 10) * 7;
  if (active && action === "attack") lean = Math.sin(progress * Math.PI) * 0.22;
  if (active && action === "flee") x += (character.side === "left" ? -1 : 1) * progress * 90;

  ctx.save();
  ctx.globalAlpha = transform.alpha ?? 1;
  ctx.translate(x + shake + (transform.dx || 0), y + hop + (transform.dy || 0));
  ctx.rotate(lean);
  const totalScale = scale * (transform.scale || 1) * (character.image ? Number(character.imageScale || 1) : 1);
  ctx.scale(totalScale, totalScale);

  if (character.image) {
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.beginPath(); ctx.ellipse(0, 128, 72, 14, 0, 0, Math.PI * 2); ctx.fill();
    const drawn = drawImageContain(
      ctx, character.image, -115, -205, 230, 330,
      Boolean(character.flip), transform.onAssetLoad
    );
    if (drawn) {
      if (active && transform.mouthOpen > 0.02) {
        drawMouth(
          ctx,
          Number(character.mouthX || 0),
          Number(character.mouthY ?? -118),
          transform.mouthOpen,
          34
        );
      }
      ctx.font = "800 21px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(5,8,20,.72)";
      const imageNameWidth = Math.max(76, ctx.measureText(character.name).width + 28);
      ctx.beginPath(); ctx.roundRect(-imageNameWidth / 2, 138, imageNameWidth, 34, 17); ctx.fill();
      ctx.fillStyle = "white";
      ctx.fillText(character.name, 0, 161);
      ctx.restore();
      return;
    }
    // Image not loaded yet: fall through to the default character.
  }

  ctx.fillStyle = "rgba(0,0,0,.28)";
  ctx.beginPath(); ctx.ellipse(0, 128 - hop / scale, 62, 14, 0, 0, Math.PI * 2); ctx.fill();

  // Legs and shoes
  ctx.strokeStyle = "#1f2937";
  ctx.lineWidth = 17;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-18, 72); ctx.lineTo(-28, 118); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(18, 72); ctx.lineTo(30, 118); ctx.stroke();
  ctx.fillStyle = "#111827";
  ctx.beginPath(); ctx.ellipse(-34, 124, 24, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(36, 124, 24, 10, 0, 0, Math.PI * 2); ctx.fill();

  // Body
  ctx.fillStyle = character.color || "#7c5cff";
  ctx.beginPath(); ctx.roundRect(-48, -8, 96, 92, 28); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.22)";
  ctx.beginPath(); ctx.roundRect(-36, 4, 72, 18, 9); ctx.fill();

  // Arms
  ctx.strokeStyle = character.color || "#7c5cff";
  ctx.lineWidth = 16;
  const armLift = active && (action === "attack" || action === "heal") ? -48 : 22;
  ctx.beginPath(); ctx.moveTo(-42, 18); ctx.lineTo(-72, 48); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(42, 18); ctx.lineTo(74, armLift); ctx.stroke();
  ctx.fillStyle = "#ffd7b3";
  ctx.beginPath(); ctx.arc(-74, 50, 11, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(76, armLift - 2, 11, 0, Math.PI * 2); ctx.fill();

  if (active && action === "attack") {
    ctx.strokeStyle = "rgba(255,255,255,.95)";
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(58, -10, 72, -1.1, 0.55); ctx.stroke();
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(58, -10, 84, -1, 0.45); ctx.stroke();
  }
  if (active && action === "heal") {
    ctx.fillStyle = "rgba(53,224,161,.9)";
    for (let i = 0; i < 12; i++) {
      const angle = time * 2 + i;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * 72, Math.sin(angle) * 48 - 10, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Head, hair, face
  ctx.fillStyle = "#ffd7b3";
  ctx.beginPath(); ctx.arc(0, -58, 48, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#2b211f";
  ctx.beginPath(); ctx.arc(0, -72, 49, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillRect(-49, -76, 98, 18);
  ctx.fillStyle = "#111827";
  ctx.beginPath(); ctx.arc(-17, -54, 5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(17, -54, 5, 0, Math.PI * 2); ctx.fill();
  if (active && transform.mouthOpen > 0.02) {
    drawMouth(ctx, Number(character.mouthX || 0), -32 + Number(character.mouthY || 0), transform.mouthOpen, 30);
  } else {
    ctx.strokeStyle = "#9a3412";
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (active && action === "shake") {
      ctx.moveTo(-13, -30); ctx.lineTo(13, -30);
    } else {
      ctx.arc(0, -38, 15, 0.15 * Math.PI, 0.85 * Math.PI);
    }
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(244,114,182,.55)";
  ctx.beginPath(); ctx.ellipse(-30, -38, 10, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(30, -38, 10, 6, 0, 0, Math.PI * 2); ctx.fill();

  // Emoji badge and name
  ctx.font = "34px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(character.emoji || "⭐", 0, 48);
  ctx.font = "800 21px system-ui";
  ctx.fillStyle = "rgba(5,8,20,.72)";
  const nameWidth = Math.max(76, ctx.measureText(character.name).width + 28);
  ctx.beginPath(); ctx.roundRect(-nameWidth / 2, 138, nameWidth, 34, 17); ctx.fill();
  ctx.fillStyle = "white";
  ctx.fillText(character.name, 0, 161);
  ctx.restore();
}

/**
 * Paint the choice buttons on the canvas. This is what a viewer of the
 * exported WebM short sees; the same rectangles are click targets in
 * the studio and in the standalone HTML player.
 */
export function drawChoiceOverlay(ctx, choices, selectedIndex = -1) {
  const rects = choiceButtonRects(choices.length);
  const panelHeight = 64 + choices.length * 76;
  ctx.fillStyle = "rgba(5,8,20,.82)";
  roundedRectPath(ctx, 28, 196, 484, panelHeight, 26);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.35)";
  ctx.lineWidth = 2;
  roundedRectPath(ctx, 28, 196, 484, panelHeight, 26);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#00d4ff";
  ctx.font = "900 22px system-ui";
  ctx.fillText("🤔 CHỌN ĐI", 270, 234);

  choices.forEach((choice, index) => {
    const rect = rects[index];
    const selected = index === selectedIndex;
    ctx.fillStyle = selected ? "#7c5cff" : "rgba(28,36,66,.96)";
    roundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, 18);
    ctx.fill();
    ctx.strokeStyle = selected ? "#ffffff" : "rgba(255,255,255,.45)";
    ctx.lineWidth = selected ? 4 : 2;
    roundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, 18);
    ctx.stroke();

    const label = `${index + 1}. ${choice.label}`;
    const lines = wrapText(ctx, label, rect.width - 44, "850 27px system-ui", 2);
    ctx.fillStyle = "white";
    ctx.font = "850 27px system-ui";
    ctx.textAlign = "center";
    const firstLineY = rect.y + rect.height / 2 - ((lines.length - 1) * 30) / 2 + 10;
    lines.forEach((line, lineIndex) => {
      ctx.fillText(line, 270, firstLineY + lineIndex * 30);
    });
  });
}

/**
 * Paint the outcome of the picked choice on the canvas, so short-form
 * viewers see what the choice caused even though they cannot click.
 */
export function drawResultOverlay(ctx, result) {
  const label = typeof result === "string" ? "" : result?.label || "";
  const text = typeof result === "string" ? result : result?.text || "";
  const lines = wrapText(ctx, text, 420, "800 28px system-ui", 3);
  const panelHeight = 76 + lines.length * 36;
  ctx.fillStyle = "rgba(5,8,20,.88)";
  roundedRectPath(ctx, 28, 196, 484, panelHeight, 26);
  ctx.fill();
  ctx.strokeStyle = "#35e0a1";
  ctx.lineWidth = 3;
  roundedRectPath(ctx, 28, 196, 484, panelHeight, 26);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#35e0a1";
  ctx.font = "900 23px system-ui";
  ctx.fillText(label ? `✓ ${label}` : "✓ Kết quả", 270, 238);
  ctx.fillStyle = "white";
  ctx.font = "800 28px system-ui";
  lines.forEach((line, index) => {
    ctx.fillText(line, 270, 282 + index * 36);
  });
}

/**
 * Draw one frame.
 * view: {
 *   beatIndex, beatTime,        // current beat and seconds into it
 *   time,                       // animation clock (seconds)
 *   hp, score,                  // HUD state
 *   progress,                   // 0..1 timeline progress bar
 *   overlay,                    // null | {type:"choices",choices,selectedIndex}
 *                               //      | {type:"result",label,text}
 * }
 */
export function drawScene(ctx, scene, view = {}) {
  const beats = scene.beats || [];
  const beatIndex = Math.max(0, Math.min(beats.length - 1, view.beatIndex || 0));
  const beat = beats[beatIndex];
  const duration = Number(beat?.duration || 0);
  const beatTime = Math.max(0, Math.min(duration, view.beatTime || 0));
  const progress = duration ? beatTime / duration : 1;
  const time = view.time || 0;

  const motionDuration = Number(beat?.motionDuration || duration || 0);
  const motionProgress = motionDuration ? Math.min(1, beatTime / motionDuration) : 1;
  const camera = cameraTransform(beat?.camera || "none", progress, time);

  // World layer: background + characters under the camera move.
  ctx.save();
  ctx.translate(270 + camera.dx, 480 + camera.dy);
  ctx.scale(camera.scale, camera.scale);
  ctx.translate(-270, -480);
  drawBackground(
    ctx, scene.theme, time,
    beat?.backgroundImage || scene.backgroundImage,
    view.onAssetLoad
  );
  const activeId = beat?.speaker;
  (scene.characters || []).forEach((character, index) => {
    const active = character.id === activeId;
    const x = (character.side === "left" ? 150 : 390) + Number(character.offsetX || 0);
    const y = 610 + (index % 2) * 8 + Number(character.offsetY || 0);
    const motion = active
      ? motionTransform(beat?.motion || "none", motionProgress)
      : { dx: 0, dy: 0, scale: 1, alpha: 1 };
    drawCharacter(
      ctx,
      character,
      x,
      y,
      active ? 1.08 : 0.94,
      beat?.action || "idle",
      progress,
      time,
      active,
      { ...motion, onAssetLoad: view.onAssetLoad, mouthOpen: active ? view.mouthOpen || 0 : 0 }
    );
  });
  ctx.restore();

  drawLighting(ctx, beat?.lighting || "none", progress);
  drawVfx(ctx, beat?.vfx || "none", time, progress);

  // Title and game HUD
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(5,8,20,.55)";
  roundedRectPath(ctx, 54, 34, 432, 64, 22);
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.font = "900 30px system-ui";
  ctx.fillText(String(scene.title || "").slice(0, 34), 270, 76);
  ctx.font = "800 20px system-ui";
  ctx.textAlign = "left";
  ctx.fillText(`❤️ ${view.hp ?? 100}`, 28, 132);
  ctx.textAlign = "right";
  ctx.fillText(`⭐ ${view.score ?? 0}`, 512, 132);

  if (beat) {
    const speaker = (scene.characters || []).find(
      (character) => character.id === beat.speaker
    );
    const beatText = String(beat.text || beat.caption || "");
    const visibleChars = Math.ceil(beatText.length * Math.min(1, progress * 1.7));
    const visibleText = beatText.slice(0, Math.max(1, visibleChars));
    const lines = wrapText(ctx, visibleText, 430, "800 31px system-ui");
    const boxHeight = 92 + lines.length * 38;
    ctx.fillStyle = "rgba(5,8,20,.88)";
    roundedRectPath(ctx, 28, 960 - boxHeight - 54, 484, boxHeight, 24);
    ctx.fill();
    ctx.strokeStyle = speaker?.color || "#7c5cff";
    ctx.lineWidth = 4;
    roundedRectPath(ctx, 28, 960 - boxHeight - 54, 484, boxHeight, 24);
    ctx.stroke();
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

  if (view.overlay?.type === "choices" && view.overlay.choices?.length) {
    drawChoiceOverlay(ctx, view.overlay.choices, view.overlay.selectedIndex ?? -1);
  } else if (view.overlay?.type === "result") {
    drawResultOverlay(ctx, view.overlay);
  }

  // Progress
  ctx.fillStyle = "rgba(255,255,255,.25)";
  roundedRectPath(ctx, 28, 928, 484, 8, 4);
  ctx.fill();
  ctx.fillStyle = "#00d4ff";
  roundedRectPath(ctx, 28, 928, 484 * Math.max(0, Math.min(1, view.progress || 0)), 8, 4);
  ctx.fill();
}
