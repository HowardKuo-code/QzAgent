// Spaced repetition, v1 (Arch.html §6.3): the number of correct answers in a
// row decides when the word comes back. 5 in a row = mastered.
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
export const INTERVALS = [10 * MINUTE, 1 * DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY];
export const MASTERED_AT = 5;

export function nextReview(word, correct, now = new Date()) {
  const correctStreak = correct ? (word.correctStreak ?? 0) + 1 : 0;
  const wait = INTERVALS[Math.min(correctStreak, INTERVALS.length - 1)];
  return {
    correctStreak,
    status: correctStreak >= MASTERED_AT ? "mastered" : "learning",
    nextReviewAt: new Date(now.getTime() + wait).toISOString(),
  };
}

const normalize = (s) =>
  s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "").trim();

// Spellings accepted for a headword from the list:
//   "achieve(ment)" -> achieve, achievement
//   "bicycle/bike"  -> bicycle, bike
//   "Mrs."          -> mrs
export function acceptedSpellings(word) {
  const out = new Set();
  for (const part of word.split("/")) {
    const p = part.trim();
    if (!p) continue;
    if (/\(.*\)/.test(p)) {
      out.add(normalize(p.replace(/\([^)]*\)/g, "")));
      out.add(normalize(p.replace(/[()]/g, "")));
    } else {
      out.add(normalize(p));
    }
  }
  out.delete("");
  return out;
}

export function isCorrectSpelling(word, answer) {
  return acceptedSpellings(word).has(normalize(answer));
}
