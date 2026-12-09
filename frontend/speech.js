// Plays the quiz out loud. Uses the audio files made by `npm run tts`
// (listed in audio/manifest.json); a word without a file, or whose meaning
// was edited after its file was made, is read by the browser's own voice.
import { spokenEnglish, spokenChinese, audioKey, PHRASES } from "./spoken.js";

let manifest = { words: {}, phrases: {} };
let run = 0; // bumps on every stop(), so an older sequence quits
let current = null;

export async function loadManifest() {
  try {
    const res = await fetch("audio/manifest.json", { cache: "no-store" });
    if (res.ok) manifest = await res.json();
  } catch {
    // no audio generated yet: everything falls back to the browser voice
  }
}

export function stop() {
  run++;
  if (current) {
    current.pause();
    current = null;
  }
  window.speechSynthesis?.cancel();
}

function playFile(src) {
  return new Promise((resolve) => {
    const audio = new Audio(src);
    current = audio;
    audio.onended = () => resolve(true);
    audio.onerror = () => resolve(false);
    const started = audio.play();
    if (started?.catch) started.catch(() => resolve(false)); // e.g. autoplay blocked
  });
}

function speakText(text, lang) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = lang.startsWith("en") ? 0.9 : 1;
    u.onend = u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

// clip = { file?, text, lang }
export async function play(clips) {
  stop();
  const mine = run;
  for (const clip of clips) {
    if (mine !== run) return;
    const ok = clip.file ? await playFile(`audio/${clip.file}`) : false;
    if (mine !== run) return;
    if (!ok) await speakText(clip.text, clip.lang);
  }
}

export function englishClip(word) {
  return { file: manifest.words[audioKey(word.word)]?.en, text: spokenEnglish(word.word), lang: "en-US" };
}

export function chineseClip(word) {
  const m = manifest.words[audioKey(word.word)];
  // Only use the file if it was made from the current meaning.
  const file = m && m.zhText === word.meaning ? m.zh : undefined;
  return { file, text: spokenChinese(word.meaning), lang: "zh-TW" };
}

export function phraseClip(id) {
  return { file: manifest.phrases[id], text: PHRASES[id], lang: "zh-TW" };
}
