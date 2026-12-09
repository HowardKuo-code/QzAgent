import { test } from "node:test";
import assert from "node:assert/strict";
import { todayIn, addDays } from "../src/dates.js";
import { nextStreak } from "../src/stats.js";
import { validateWord, wordKey } from "../src/words.js";
import { acceptedSpellings, isCorrectSpelling, nextReview } from "../src/srs.js";

test("todayIn uses the user's time zone", () => {
  const t = new Date("2026-12-09T17:30:00Z"); // 01:30 on Dec 10 in Taipei
  assert.equal(todayIn("Asia/Taipei", t), "2026-12-10");
  assert.equal(todayIn("UTC", t), "2026-12-09");
  assert.equal(todayIn("Not/AZone", t), "2026-12-09"); // falls back to UTC
  assert.equal(todayIn(undefined, t), "2026-12-09");
});

test("addDays crosses month and year boundaries", () => {
  assert.equal(addDays("2026-12-01", -1), "2026-11-30");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("nextStreak: first day, same day, next day, gap", () => {
  assert.deepEqual(nextStreak(null, "2026-12-09"), {
    currentStreak: 1, longestStreak: 1, lastStudyDate: "2026-12-09",
  });
  const s = { currentStreak: 4, longestStreak: 10, lastStudyDate: "2026-12-08" };
  assert.equal(nextStreak(s, "2026-12-08").currentStreak, 4);
  assert.equal(nextStreak(s, "2026-12-09").currentStreak, 5);
  assert.equal(nextStreak(s, "2026-12-11").currentStreak, 1);
  assert.equal(nextStreak(s, "2026-12-11").longestStreak, 10);
});

test("validateWord trims, dedupes tags and rejects bad input", () => {
  const w = validateWord(
    { word: "  Apple ", meaning: " 蘋果 ", tags: ["fruit", " fruit", "", "TOEIC"] },
    { create: true }
  );
  assert.equal(w.word, "Apple");
  assert.equal(w.meaning, "蘋果");
  assert.deepEqual(w.tags, ["fruit", "TOEIC"]);

  assert.throws(() => validateWord({ word: "x" }, { create: true }), { code: "VALIDATION" });
  assert.throws(() => validateWord({ word: " ", meaning: "m" }, { create: true }), { code: "VALIDATION" });
  assert.throws(() => validateWord({ word: "x", meaning: "m", tags: "a,b" }, { create: true }), {
    code: "VALIDATION",
  });
  assert.throws(() => validateWord({ meaning: "" }, { create: false }), { code: "VALIDATION" });
  assert.equal(validateWord({ example: "" }, { create: false }).example, "");
});

test("validateWord: day and exam", () => {
  const w = validateWord({ word: "a", meaning: "m", day: "3", exam: "gsat" }, { create: true });
  assert.equal(w.day, 3);
  assert.equal(w.exam, "gsat");
  assert.equal(validateWord({ day: null }, { create: false }).day, null);
  assert.throws(() => validateWord({ day: 1.5 }, { create: false }), { code: "VALIDATION" });
  assert.throws(() => validateWord({ day: 0 }, { create: false }), { code: "VALIDATION" });
  assert.throws(() => validateWord({ exam: "toeic" }, { create: false }), { code: "VALIDATION" });
});

test("acceptedSpellings handles (ment), slashes and dots", () => {
  assert.deepEqual([...acceptedSpellings("achieve(ment)")].sort(), ["achieve", "achievement"]);
  assert.deepEqual([...acceptedSpellings("bicycle/bike")].sort(), ["bicycle", "bike"]);
  assert.ok(isCorrectSpelling("Mrs.", "mrs"));
  assert.ok(isCorrectSpelling("Apple", "  APPLE "));
  assert.ok(!isCorrectSpelling("apple", "appel"));
});

test("nextReview: intervals, mastered after 5, reset on wrong", () => {
  const now = new Date("2026-12-09T00:00:00Z");
  const hours = (w) => (Date.parse(w.nextReviewAt) - now.getTime()) / 3_600_000;
  let r = nextReview({ correctStreak: 0 }, true, now);
  assert.equal(r.correctStreak, 1);
  assert.equal(hours(r), 24);
  assert.equal(r.status, "learning");
  r = nextReview({ correctStreak: 4 }, true, now);
  assert.equal(r.status, "mastered");
  assert.equal(hours(r), 30 * 24);
  r = nextReview({ correctStreak: 7, status: "mastered" }, false, now);
  assert.equal(r.correctStreak, 0);
  assert.equal(r.status, "learning");
  assert.equal(hours(r) * 60, 10);
});

test("wordKey is case-insensitive", () => {
  assert.equal(wordKey(" Apple"), wordKey("apple"));
});
