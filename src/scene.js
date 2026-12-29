export const THEMES = ["village", "night", "dungeon", "space", "sunset"];
export const ACTIONS = ["idle", "hop", "shake", "attack", "heal", "flee"];
export const MOTIONS = ["none", "enter-left", "enter-right", "hop", "shake", "zoom-in", "fade-in"];
export const CAMERAS = ["none", "pan-left", "pan-right", "zoom-in", "zoom-out", "shake"];
export const LIGHTINGS = ["none", "day", "sunset", "night", "dark"];
export const VFX = ["none", "rain", "snow", "sparks", "flash"];
export const MAX_ASSET_DATA_URL_LENGTH = 2_500_000;
export const MAX_MODEL_DATA_URL_LENGTH = 2_500_000;
export const MODEL_FORMATS = ["glb", "gltf"];
const MODEL_DATA_URL = /^data:model\/(gltf-binary|gltf\+json);base64,[a-z0-9+/=\s]+$/i;
const ASSET_DATA_URL = /^data:image\/(png|webp|jpeg);base64,[a-z0-9+/=\s]+$/i;

export function isAssetDataUrl(value) {
  return typeof value === "string" && value.length <= MAX_ASSET_DATA_URL_LENGTH && ASSET_DATA_URL.test(value);
}

function validateAsset(errors, label, value) {
  if (value === undefined || value === null || value === "") return;
  if (typeof value !== "string" || !ASSET_DATA_URL.test(value)) {
    errors.push(`${label} image must be a PNG, WebP or JPG data URL.`);
  } else if (value.length > MAX_ASSET_DATA_URL_LENGTH) {
    errors.push(`${label} image is too large for local storage (keep each image under about 1.8 MB).`);
  }
}

function validateEnum(errors, label, value, allowed) {
  if (value !== undefined && !allowed.includes(value)) {
    errors.push(`${label} must be one of: ${allowed.join(", ")}.`);
  }
}

export function cloneScene(scene) {
  return JSON.parse(JSON.stringify(scene));
}

/**
 * Give every beat a stable id when it does not have one yet.
 * Old scenes without beat ids keep working; ids are only required
 * when a choice (or a beat) branches with `next: "<beatId>"`.
 * Existing ids are left untouched so duplicate ids still surface
 * as validation errors instead of being silently rewritten.
 */
export function ensureBeatIds(scene) {
  if (!scene || !Array.isArray(scene.beats)) return scene;
  const used = new Set(
    scene.beats.map((beat) => beat?.id).filter((id) => typeof id === "string" && id)
  );
  scene.beats.forEach((beat, index) => {
    if (typeof beat.id === "string" && beat.id) return;
    let candidate = `beat-${index + 1}`;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `beat-${index + 1}-${suffix}`;
      suffix += 1;
    }
    beat.id = candidate;
    used.add(candidate);
  });
  return scene;
}

function validateNext(errors, scene, beatIds, ownerLabel, next) {
  if (next === undefined || next === null) return;
  if (typeof next !== "string" || !next.trim()) {
    errors.push(`${ownerLabel} next must be a beat id or null.`);
    return;
  }
  if (!beatIds.has(next)) {
    errors.push(`${ownerLabel} branches to unknown beat id: ${next}.`);
  }
  void scene;
}

function validateVoice(errors, voice) {
  if (voice === undefined || voice === null) return;
  if (typeof voice !== "object") { errors.push("Voice settings must be an object."); return; }
  if (voice.enabled !== undefined && typeof voice.enabled !== "boolean") errors.push("Voice enabled must be true or false.");
  if (voice.readCaption !== undefined && typeof voice.readCaption !== "boolean") errors.push("Voice readCaption must be true or false.");
  if (voice.rate !== undefined && !(Number(voice.rate) >= 0.5 && Number(voice.rate) <= 2)) errors.push("Voice rate must be between 0.5 and 2.");
  if (voice.pitch !== undefined && !(Number(voice.pitch) >= 0 && Number(voice.pitch) <= 2)) errors.push("Voice pitch must be between 0 and 2.");
  if (voice.lang !== undefined && !/^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(String(voice.lang))) errors.push("Voice lang must look like vi-VN.");
  if (voice.voiceURI !== undefined && typeof voice.voiceURI !== "string") errors.push("Voice voiceURI must be a string.");
}

function validateModel(errors, label, model) {
  if (model === undefined || model === null) return;
  if (typeof model !== "object") { errors.push(`${label} model must be an object.`); return; }
  if (!MODEL_FORMATS.includes(model.format)) errors.push(`${label} model format must be glb or gltf.`);
  if (model.name !== undefined && typeof model.name !== "string") errors.push(`${label} model name must be a string.`);
  if (model.sessionOnly !== undefined && typeof model.sessionOnly !== "boolean") errors.push(`${label} model sessionOnly must be true or false.`);
  if (model.dataUrl !== undefined && model.dataUrl !== null && model.dataUrl !== "") {
    if (typeof model.dataUrl !== "string" || !MODEL_DATA_URL.test(model.dataUrl)) {
      errors.push(`${label} model dataUrl must be a GLB/GLTF data URL.`);
    } else if (model.dataUrl.length > MAX_MODEL_DATA_URL_LENGTH) {
      errors.push(`${label} model is too large for local storage (keep GLB under about 1.8 MB).`);
    }
    if (model.format === "gltf") errors.push(`${label} GLTF with external files is session-only; store a GLB to keep it in the scene.`);
  }
  if (model.scale !== undefined && !(Number(model.scale) >= 0.05 && Number(model.scale) <= 10)) errors.push(`${label} model scale must be between 0.05 and 10.`);
  if (model.rotationY !== undefined && !(Number.isFinite(Number(model.rotationY)) && Math.abs(Number(model.rotationY)) <= 720)) errors.push(`${label} model rotationY must be between -720 and 720.`);
}

export function validateScene(scene) {
  const errors = [];
  if (!scene || typeof scene !== "object") return ["Scene must be an object."];
  if (!String(scene.title || "").trim()) errors.push("Title is required.");
  if (!THEMES.includes(scene.theme)) errors.push(`Theme must be one of: ${THEMES.join(", ")}.`);
  validateAsset(errors, "Scene background", scene.backgroundImage);
  validateVoice(errors, scene.voice);
  if (!Array.isArray(scene.characters) || scene.characters.length < 1) {
    errors.push("At least one character is required.");
  }
  const ids = new Set();
  for (const [index, character] of (scene.characters || []).entries()) {
    if (!character.id) errors.push(`Character ${index + 1} needs an id.`);
    if (ids.has(character.id)) errors.push(`Duplicate character id: ${character.id}.`);
    ids.add(character.id);
    if (!String(character.name || "").trim()) errors.push(`Character ${index + 1} needs a name.`);
    validateAsset(errors, `Character ${index + 1}`, character.image);
    if (character.imageScale !== undefined && !(Number(character.imageScale) >= 0.2 && Number(character.imageScale) <= 3)) {
      errors.push(`Character ${index + 1} imageScale must be between 0.2 and 3.`);
    }
    if (character.flip !== undefined && typeof character.flip !== "boolean") {
      errors.push(`Character ${index + 1} flip must be true or false.`);
    }
    validateModel(errors, `Character ${index + 1}`, character.model);
    for (const field of ["mouthX", "mouthY"]) {
      if (character[field] !== undefined && !(Number.isFinite(Number(character[field])) && Math.abs(Number(character[field])) <= 260)) {
        errors.push(`Character ${index + 1} ${field} must be between -260 and 260.`);
      }
    }
    for (const field of ["offsetX", "offsetY"]) {
      if (character[field] !== undefined && !(Number.isFinite(Number(character[field])) && Math.abs(Number(character[field])) <= 540)) {
        errors.push(`Character ${index + 1} ${field} must be between -540 and 540.`);
      }
    }
  }
  if (!Array.isArray(scene.beats) || scene.beats.length < 1) {
    errors.push("At least one beat is required.");
  }

  const beatIds = new Set();
  for (const [index, beat] of (scene.beats || []).entries()) {
    if (beat.id !== undefined && (typeof beat.id !== "string" || !beat.id.trim())) {
      errors.push(`Beat ${index + 1} id must be a non-empty string.`);
    } else if (beat.id) {
      if (beatIds.has(beat.id)) errors.push(`Duplicate beat id: ${beat.id}.`);
      beatIds.add(beat.id);
    }
  }

  for (const [index, beat] of (scene.beats || []).entries()) {
    if (!ids.has(beat.speaker)) errors.push(`Beat ${index + 1} references an unknown speaker.`);
    if (!String(beat.text || "").trim() && !String(beat.caption || "").trim()) errors.push(`Beat ${index + 1} needs text.`);
    if (beat.caption !== undefined && typeof beat.caption !== "string") errors.push(`Beat ${index + 1} caption must be a string.`);
    if (!ACTIONS.includes(beat.action || "idle")) errors.push(`Beat ${index + 1} has an unknown action.`);
    if (!(Number(beat.duration) > 0)) errors.push(`Beat ${index + 1} needs a positive duration.`);
    validateAsset(errors, `Beat ${index + 1} background`, beat.backgroundImage);
    validateEnum(errors, `Beat ${index + 1} motion`, beat.motion, MOTIONS);
    validateEnum(errors, `Beat ${index + 1} camera`, beat.camera, CAMERAS);
    validateEnum(errors, `Beat ${index + 1} lighting`, beat.lighting, LIGHTINGS);
    validateEnum(errors, `Beat ${index + 1} vfx`, beat.vfx, VFX);
    if (beat.motionDuration !== undefined && !(Number(beat.motionDuration) > 0 && Number(beat.motionDuration) <= 30)) {
      errors.push(`Beat ${index + 1} motionDuration must be between 0 and 30 seconds.`);
    }
    validateNext(errors, scene, beatIds, `Beat ${index + 1}`, beat.next);
    if (beat.choices !== undefined) {
      if (!Array.isArray(beat.choices) || beat.choices.length < 2) {
        errors.push(`Beat ${index + 1} choices must contain at least two options.`);
      } else {
        for (const [choiceIndex, choice] of beat.choices.entries()) {
          if (!String(choice.label || "").trim()) errors.push(`Beat ${index + 1} has an empty choice label.`);
          if (!String(choice.result || "").trim()) errors.push(`Beat ${index + 1} has an empty choice result.`);
          validateNext(
            errors,
            scene,
            beatIds,
            `Beat ${index + 1} choice ${choiceIndex + 1}`,
            choice.next
          );
        }
      }
    }
  }
  return errors;
}

export function sceneDuration(scene) {
  return (scene.beats || []).reduce((sum, beat) => sum + Number(beat.duration || 0), 0);
}

export function beatStartTime(scene, beatIndex) {
  return (scene.beats || [])
    .slice(0, Math.max(0, beatIndex))
    .reduce((sum, beat) => sum + Number(beat.duration || 0), 0);
}

export function beatAtTime(scene, seconds) {
  let cursor = 0;
  for (const [index, beat] of (scene.beats || []).entries()) {
    const duration = Number(beat.duration || 0);
    if (seconds < cursor + duration || index === scene.beats.length - 1) {
      return {
        beat,
        index,
        beatTime: Math.max(0, Math.min(duration, seconds - cursor)),
        progress: duration ? Math.max(0, Math.min(1, (seconds - cursor) / duration)) : 1,
      };
    }
    cursor += duration;
  }
  return null;
}

/**
 * Resolve where playback goes after a beat.
 * - `choice.next` (a beat id) branches to that beat; `null` ends the scene.
 * - Without a choice, `beat.next` does the same for unconditional jumps,
 *   which lets two branches converge on one ending beat.
 * - With neither, playback falls through to the next beat in the list,
 *   so scenes written before branching existed behave exactly as before.
 * Returns a beat index, or null when the scene ends.
 */
export function nextBeatIndex(scene, beatIndex, choice) {
  const beats = scene?.beats || [];
  const beat = beats[beatIndex];
  let target;
  if (choice && "next" in choice) {
    target = choice.next;
  } else if (beat && "next" in beat) {
    target = beat.next;
  } else {
    return beatIndex + 1 < beats.length ? beatIndex + 1 : null;
  }
  if (target === null || target === undefined) return null;
  const found = beats.findIndex((candidate) => candidate.id === target);
  return found >= 0 ? found : null;
}

export function resolveChoiceNext(scene, beatIndex, choice) {
  return nextBeatIndex(scene, beatIndex, choice);
}

export function applyChoice(state, choice) {
  return {
    hp: Math.max(0, Math.min(100, state.hp + Number(choice.hp || 0))),
    score: Math.max(0, state.score + Number(choice.score || 0)),
    result: choice.result,
  };
}
