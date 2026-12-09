import { test } from "node:test";
import assert from "node:assert/strict";
import { todayIn, addDays } from "../src/dates.js";
import { nextStreak } from "../src/stats.js";
import { validateWord, wordKey } from "../src/words.js";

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

test("wordKey is case-insensitive", () => {
  assert.equal(wordKey(" Apple"), wordKey("apple"));
});
