export const THEMES = ["village", "night", "dungeon", "space", "sunset"];
export const ACTIONS = ["idle", "hop", "shake", "attack", "heal", "flee"];

export function cloneScene(scene) {
  return JSON.parse(JSON.stringify(scene));
}

export function validateScene(scene) {
  const errors = [];
  if (!scene || typeof scene !== "object") return ["Scene must be an object."];
  if (!String(scene.title || "").trim()) errors.push("Title is required.");
  if (!THEMES.includes(scene.theme)) errors.push(`Theme must be one of: ${THEMES.join(", ")}.`);
  if (!Array.isArray(scene.characters) || scene.characters.length < 1) {
    errors.push("At least one character is required.");
  }
  const ids = new Set();
  for (const [index, character] of (scene.characters || []).entries()) {
    if (!character.id) errors.push(`Character ${index + 1} needs an id.`);
    if (ids.has(character.id)) errors.push(`Duplicate character id: ${character.id}.`);
    ids.add(character.id);
    if (!String(character.name || "").trim()) errors.push(`Character ${index + 1} needs a name.`);
  }
  if (!Array.isArray(scene.beats) || scene.beats.length < 1) {
    errors.push("At least one beat is required.");
  }
  for (const [index, beat] of (scene.beats || []).entries()) {
    if (!ids.has(beat.speaker)) errors.push(`Beat ${index + 1} references an unknown speaker.`);
    if (!String(beat.text || "").trim()) errors.push(`Beat ${index + 1} needs text.`);
    if (!ACTIONS.includes(beat.action || "idle")) errors.push(`Beat ${index + 1} has an unknown action.`);
    if (!(Number(beat.duration) > 0)) errors.push(`Beat ${index + 1} needs a positive duration.`);
    if (beat.choices !== undefined) {
      if (!Array.isArray(beat.choices) || beat.choices.length < 2) {
        errors.push(`Beat ${index + 1} choices must contain at least two options.`);
      } else {
        for (const choice of beat.choices) {
          if (!String(choice.label || "").trim()) errors.push(`Beat ${index + 1} has an empty choice label.`);
          if (!String(choice.result || "").trim()) errors.push(`Beat ${index + 1} has an empty choice result.`);
        }
      }
    }
  }
  return errors;
}

export function sceneDuration(scene) {
  return (scene.beats || []).reduce((sum, beat) => sum + Number(beat.duration || 0), 0);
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

export function applyChoice(state, choice) {
  return {
    hp: Math.max(0, Math.min(100, state.hp + Number(choice.hp || 0))),
    score: Math.max(0, state.score + Number(choice.score || 0)),
    result: choice.result,
  };
}
