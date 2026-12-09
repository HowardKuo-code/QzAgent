// How a word from the list is read aloud. Shared by the page and local/tts.js.
//   "achieve(ment)" -> "achieve, achievement"
//   "bicycle/bike"  -> "bicycle, bike"
export function spokenEnglish(word) {
  const forms = [];
  for (const part of word.split("/")) {
    const p = part.trim();
    if (!p) continue;
    if (/\(.*\)/.test(p)) {
      forms.push(p.replace(/\([^)]*\)/g, "").trim(), p.replace(/[()]/g, "").trim());
    } else {
      forms.push(p);
    }
  }
  return [...new Set(forms)].join(", ");
}

// Merged meanings are stored as "a / b"; read them as one list.
export const spokenChinese = (meaning) => meaning.replace(/\s*\/\s*/g, "；");

// Key used for a word in audio/manifest.json (same rule as the database key).
export const audioKey = (word) => word.normalize("NFC").trim().toLowerCase();

// Fixed phrases, all read in Chinese.
export const PHRASES = {
  "answer-zh": "請回答中文",
  "answer-en": "請回答英文",
  correct: "答對了",
  wrong: "答錯了，正確答案是",
  1: "一",
  2: "二",
  3: "三",
  4: "四",
};
