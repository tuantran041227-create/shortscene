/**
 * Browser text-to-speech helpers + approximate lip-sync timing.
 *
 * SpeechSynthesis voices belong to the visitor's device/browser, so
 * the exact voice, quality and even availability vary by machine.
 * Mouth movement is an estimate from the text (syllable-ish rhythm),
 * not phoneme-accurate lip-sync.
 *
 * pickVoice / estimateSyllables / mouthOpenAmount / beatSpeechText are
 * self-contained: src/export.js serializes them into the standalone
 * HTML player.
 */

export const DEFAULT_VOICE = {
  enabled: false,
  lang: "vi-VN",
  voiceURI: "",
  rate: 1,
  pitch: 1,
  readCaption: true,
};

/** Prefer an exact saved voice, then vi-VN, then any vi*, then default. */
export function pickVoice(voices, settings = {}) {
  const list = Array.isArray(voices) ? voices.filter(Boolean) : [];
  if (!list.length) return null;
  if (settings.voiceURI) {
    const exact = list.find((voice) => voice.voiceURI === settings.voiceURI);
    if (exact) return exact;
  }
  const wanted = String(settings.lang || "vi-VN").toLowerCase();
  const byLang = (target) =>
    list.find((voice) => String(voice.lang || "").toLowerCase() === target) ||
    list.find((voice) => String(voice.lang || "").toLowerCase().startsWith(target.split("-")[0]));
  return (
    byLang(wanted) ||
    byLang("vi-vn") ||
    list.find((voice) => voice.default) ||
    list[0]
  );
}

/**
 * Rough syllable estimate. Vietnamese words are mostly one syllable
 * each, so word count is a decent base; long words add a bit.
 */
export function estimateSyllables(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  return words.reduce((sum, word) => {
    const clean = word.replace(/[^\p{L}\p{N}]/gu, "");
    return sum + Math.max(1, Math.round(clean.length / 6));
  }, 0);
}

/**
 * Mouth openness 0..1 at `elapsed` seconds into speaking `text`.
 * Deterministic: same inputs, same frame. Closes during pauses
 * implied by punctuation and after the estimated speech ends.
 */
export function mouthOpenAmount(text, elapsed, options = {}) {
  const clean = String(text || "").trim();
  if (!clean || !(elapsed >= 0)) return 0;
  const rate = Math.max(0.5, Math.min(2, Number(options.rate || 1)));
  const syllables = estimateSyllables(clean);
  // ~4.2 syllables/sec at rate 1 is a natural Vietnamese pace.
  const speechSeconds = Math.max(0.35, syllables / (4.2 * rate));
  const window = Math.min(speechSeconds, Number(options.duration || speechSeconds));
  if (elapsed > window) return 0;
  const syllableIndex = Math.min(syllables - 1, Math.floor((elapsed / speechSeconds) * syllables));
  const phase = ((elapsed / speechSeconds) * syllables) % 1;
  // Open-close pulse per syllable, with a little per-syllable variety.
  const pulse = Math.sin(phase * Math.PI);
  const variety = 0.72 + 0.28 * Math.abs(Math.sin(syllableIndex * 2.39));
  const fade = Math.min(1, elapsed / 0.08, Math.max(0, (window - elapsed) / 0.12));
  return Math.max(0, Math.min(1, pulse * variety * fade));
}

/** Text to speak for a beat: dialogue first, caption as fallback. */
export function beatSpeechText(beat, settings = {}) {
  const dialogue = String(beat?.text || "").trim();
  if (dialogue) return dialogue;
  if (settings.readCaption === false) return "";
  return String(beat?.caption || "").trim();
}

export function normalizeVoiceSettings(settings) {
  const merged = { ...DEFAULT_VOICE, ...(settings || {}) };
  return {
    enabled: Boolean(merged.enabled),
    lang: String(merged.lang || "vi-VN"),
    voiceURI: String(merged.voiceURI || ""),
    rate: Math.max(0.5, Math.min(2, Number(merged.rate || 1))),
    pitch: Math.max(0, Math.min(2, Number(merged.pitch ?? 1))),
    readCaption: merged.readCaption !== false,
  };
}

/**
 * Speak one beat. Returns true when an utterance was queued.
 * NOTE: SpeechSynthesis audio cannot be captured by MediaRecorder,
 * so exported WebM/MP4 video does not contain this voice.
 */
export function speakText(text, settings, synth = globalThis.speechSynthesis) {
  const clean = String(text || "").trim();
  if (!clean || !synth || typeof SpeechSynthesisUtterance === "undefined") return false;
  const normalized = normalizeVoiceSettings(settings);
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = normalized.lang;
  utterance.rate = normalized.rate;
  utterance.pitch = normalized.pitch;
  const voice = pickVoice(synth.getVoices ? synth.getVoices() : [], normalized);
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
  return true;
}

export function stopSpeaking(synth = globalThis.speechSynthesis) {
  try { synth?.cancel(); } catch { /* no synth on this device */ }
}
