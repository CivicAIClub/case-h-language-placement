// The three guides, their voices and their recorded lines.
//
// Each guide has its own macOS voice. scripts/make-sol-prompts.mjs records every line in
// that voice into assets/voices/<guide>/ and lists what it made in voice-manifest.js.
// Until a guide's own clip exists, the guide plays the original Sol clip instead.
import {SOL_GREETING, STUDENT_PROMPTS, solAudioUrl} from '../student-audio.js';
import {OWN_VOICE_CLIPS} from './voice-manifest.js';

export const GUIDES = Object.freeze([
  Object.freeze({id:'sol', name:'Sol', animal:'griffin', voice:'Paulina (Enhanced)', locale:'es_MX',
    greeting:'¡Hola! Soy Sol. Vamos a conversar un poco en español.'}),
  Object.freeze({id:'luna', name:'Luna', animal:'Iberian lynx', voice:'Mónica (Enhanced)', locale:'es_ES',
    greeting:'¡Hola! Soy Luna. Vamos a conversar un poco en español.'}),
  Object.freeze({id:'rio', name:'Río', animal:'capybara', voice:'Juan (Enhanced)', locale:'es_MX',
    greeting:'¡Hola! Soy Río. Vamos a conversar un poco en español.'})
]);

export const guideById = id => GUIDES.find(guide => guide.id === id) ?? null;

// Every line a guide says: the greeting, then each question, in the test's order.
export const CLIP_IDS = Object.freeze(['greeting', ...STUDENT_PROMPTS.keys()]);

export function ownVoiceUrl(guideId, clipId) {
  if (!guideById(guideId) || !CLIP_IDS.includes(clipId)) return null;
  return `/case-h-language-placement/assets/voices/${guideId}/${clipId}-v1.mp3`;
}

// What to play for one line, and the words in it (the lip sync reads the words).
// ownVoice is false while the guide still borrows the original Sol recording.
export function guideClip(guideId, clipId) {
  const guide = guideById(guideId);
  if (!guide || !CLIP_IDS.includes(clipId)) return null;
  const ownVoice = (OWN_VOICE_CLIPS[guideId] ?? []).includes(clipId);
  const text = clipId === 'greeting' ? (ownVoice ? guide.greeting : SOL_GREETING) : STUDENT_PROMPTS.get(clipId);
  return {url: ownVoice ? ownVoiceUrl(guideId, clipId) : solAudioUrl(clipId), text, ownVoice};
}
