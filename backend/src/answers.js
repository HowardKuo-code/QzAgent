// Answer records (答題紀錄): every quiz answer is stored under the user as
//   pk = USER#<id>, sk = ANSWER#<answeredAt ISO>#<word key>
// with the time, what was answered and whether it was correct. The same
// transaction moves the word along the spaced-repetition schedule and adds to
// the daily and total statistics.
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { doc, TABLE } from "./db.js";
import { HttpError } from "./errors.js";
import { todayIn } from "./dates.js";
import { buildUpdate, statsWrites, transactWithStats, userPk } from "./stats.js";
import { isCorrectSpelling, nextReview } from "./srs.js";
import { loadWord, notFound, publicWord, wordKey } from "./words.js";
import { decodeCursor, encodeCursor } from "./paging.js";

// en-zh:  shown the English word, picked its Chinese meaning out of 4 (server checks)
// zh-en:  shown the Chinese meaning, picked the English word out of 4 (server checks)
// spell:  shown the meaning, typed the English word                   (server checks)
// self:   flashcard, user says remembered or forgot                   (client sends correct)
// choice: older name for en-zh, still accepted
// Whatever was picked, only the question word (body.word) is updated.
export const MODES = ["en-zh", "zh-en", "spell", "self", "choice"];

const invalid = (message) => new HttpError(400, "VALIDATION", message);

function validateAnswer(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("body must be a JSON object");
  }
  if (typeof body.word !== "string" || !body.word.trim()) throw invalid("word is required");
  if (!MODES.includes(body.mode)) throw invalid(`mode must be one of ${MODES.join(", ")}`);
  if (body.mode === "self") {
    if (typeof body.correct !== "boolean") throw invalid("correct (true/false) is required for mode self");
  } else if (typeof body.answer !== "string") {
    throw invalid(`answer is required for mode ${body.mode}`);
  }
  if (typeof body.answer === "string" && body.answer.length > 500) throw invalid("answer is too long");
  let durationMs;
  if (body.durationMs !== undefined) {
    durationMs = Number(body.durationMs);
    if (!Number.isInteger(durationMs) || durationMs < 0 || durationMs > 3_600_000) {
      throw invalid("durationMs must be a whole number of milliseconds up to one hour");
    }
  }
  return { word: body.word, mode: body.mode, answer: body.answer, correct: body.correct, durationMs };
}

// The English word is the expected answer when the question shows Chinese.
const answersInEnglish = (mode) => mode === "spell" || mode === "zh-en";

function judge(mode, item, input) {
  if (mode === "spell") return isCorrectSpelling(item.word, input.answer);
  if (mode === "zh-en") return input.answer.trim() === item.word.trim();
  if (mode === "en-zh" || mode === "choice") return input.answer.trim() === item.meaning.trim();
  return input.correct;
}

function publicAnswer(record) {
  const { pk, sk, ...rest } = record;
  return rest;
}

export async function recordAnswer({ userId, body, event }) {
  const input = validateAnswer(body);
  const now = new Date();
  const nowIso = now.toISOString();
  const today = todayIn(event.headers?.["x-timezone"]);
  let result;

  await transactWithStats(userId, async (stats) => {
    // Re-read the word on every attempt: the schedule depends on its state.
    const item = await loadWord(userId, input.word);
    if (!item) throw notFound(input.word);

    const correct = judge(input.mode, item, input);
    const next = nextReview(item, correct, now);
    const masteredDelta = (next.status === "mastered" ? 1 : 0) - (item.status === "mastered" ? 1 : 0);
    const key = wordKey(item.word);

    const record = {
      pk: userPk(userId),
      sk: `ANSWER#${nowIso}#${key}`,
      type: "answer",
      word: item.word,
      wordKey: key,
      day: item.day,
      exam: item.exam,
      mode: input.mode,
      answer: input.mode === "self" ? (correct ? "remembered" : "forgot") : input.answer,
      expected: answersInEnglish(input.mode) ? item.word : item.meaning,
      correct,
      answeredAt: nowIso,
      durationMs: input.durationMs,
    };
    result = {
      answer: publicAnswer(record),
      word: publicWord({ ...item, ...next, reviewCount: (item.reviewCount ?? 0) + 1, lastReviewedAt: nowIso }),
    };

    return [
      { Put: { TableName: TABLE, Item: record, ConditionExpression: "attribute_not_exists(pk)" } },
      {
        Update: buildUpdate(
          { pk: item.pk, sk: item.sk },
          { set: { ...next, lastReviewedAt: nowIso, updatedAt: nowIso }, add: { reviewCount: 1 } },
          {
            // Guard against another answer for the same word at the same time.
            expression: "#cStatus = :cStatus AND #cStreak = :cStreak",
            names: { "#cStatus": "status", "#cStreak": "correctStreak" },
            values: { ":cStatus": item.status, ":cStreak": item.correctStreak ?? 0 },
          }
        ),
      },
      ...statsWrites(userId, {
        stats,
        today,
        now: nowIso,
        totals: { totalReviews: 1, totalCorrect: correct ? 1 : 0, mastered: masteredDelta },
        daily: { reviews: 1, correct: correct ? 1 : 0, newlyMastered: masteredDelta > 0 ? 1 : 0 },
        study: true,
      }),
    ];
  });
  return { status: 201, body: result };
}

// GET /answers?word=&from=&to=&limit=&cursor=   (newest first)
// from / to: ISO dates or times, e.g. 2026-12-01 or 2026-12-09T10:00:00Z
export async function listAnswers({ userId, query }) {
  const pk = userPk(userId);
  for (const k of ["from", "to"]) {
    if (query[k] && Number.isNaN(Date.parse(query[k]))) throw invalid(`${k} must be a date, e.g. 2026-12-01`);
  }
  const from = query.from ? new Date(query.from).toISOString() : "";
  // A date-only "to" (2026-12-09) includes that whole day (UTC).
  const toMs = query.to ? Date.parse(query.to) + (/^\d{4}-\d{2}-\d{2}$/.test(query.to) ? 86_399_999 : 0) : null;
  const to = toMs !== null ? new Date(toMs).toISOString() : "￿";
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);

  const values = { ":pk": pk, ":from": `ANSWER#${from}`, ":to": `ANSWER#${to}` };
  let filter;
  const names = {};
  if (query.word) {
    names["#wordKey"] = "wordKey";
    values[":wordKey"] = wordKey(query.word);
    filter = "#wordKey = :wordKey";
  }
  const out = await doc.send(
    new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: "pk = :pk AND sk BETWEEN :from AND :to",
      FilterExpression: filter,
      ExpressionAttributeNames: filter ? names : undefined,
      ExpressionAttributeValues: values,
      ExclusiveStartKey: decodeCursor(query.cursor, pk, "ANSWER#"),
      ScanIndexForward: false,
      Limit: limit,
    })
  );
  return {
    body: {
      answers: (out.Items ?? []).map(publicAnswer),
      nextCursor: encodeCursor(out.LastEvaluatedKey),
    },
  };
}
