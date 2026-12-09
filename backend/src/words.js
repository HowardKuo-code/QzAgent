// Words: create, list, get, update, delete (Arch.html §5, §6.1).
import { GetCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { doc, TABLE } from "./db.js";
import { HttpError } from "./errors.js";
import { todayIn } from "./dates.js";
import { buildUpdate, statsWrites, transactWithStats, userPk } from "./stats.js";
import { decodeCursor, encodeCursor } from "./paging.js";

export const STATUSES = ["new", "learning", "mastered"];
// gsat = 學測 (the 4000 list), ast = 指考 (the extra words up to 7000)
export const EXAMS = ["gsat", "ast"];
export const MAX_DAY = 1000;

// One entry per spelling, case-insensitive (decision D4).
export const wordKey = (word) => word.normalize("NFC").trim().toLowerCase();
export const wordSk = (word) => `WORD#${wordKey(word)}`;

function invalid(message) {
  return new HttpError(400, "VALIDATION", message);
}

function cleanString(value, field, max, { required }) {
  if (value === undefined || value === null) {
    if (required) throw invalid(`${field} is required`);
    return undefined;
  }
  if (typeof value !== "string") throw invalid(`${field} must be a string`);
  const s = value.normalize("NFC").trim();
  if (required && !s) throw invalid(`${field} is required`);
  if (s.length > max) throw invalid(`${field} is longer than ${max} characters`);
  return s;
}

function cleanTags(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw invalid("tags must be a list");
  const tags = [];
  for (const t of value) {
    if (typeof t !== "string") throw invalid("each tag must be a string");
    const s = t.normalize("NFC").trim();
    if (!s) continue;
    if (s.length > 30) throw invalid("a tag is longer than 30 characters");
    if (!tags.includes(s)) tags.push(s);
  }
  if (tags.length > 10) throw invalid("at most 10 tags");
  return tags;
}

// day: integer 1..MAX_DAY; null clears it (update only). undefined = not given.
function cleanDay(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_DAY) throw invalid(`day must be a whole number from 1 to ${MAX_DAY}`);
  return n;
}

function cleanExam(value) {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (!EXAMS.includes(value)) throw invalid(`exam must be one of ${EXAMS.join(", ")}`);
  return value;
}

// create: word + meaning required. update: word not allowed (it is the key).
export function validateWord(body, { create }) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw invalid("body must be a JSON object");
  }
  const out = {
    // meaning may be left out of an update, but never set to empty
    meaning: cleanString(body.meaning, "meaning", 500, { required: create || body.meaning !== undefined }),
    example: cleanString(body.example, "example", 1000, { required: false }),
    pos: cleanString(body.pos, "pos", 40, { required: false }),
    tags: cleanTags(body.tags),
    day: cleanDay(body.day),
    exam: cleanExam(body.exam),
  };
  if (create) out.word = cleanString(body.word, "word", 100, { required: true });
  return out;
}

// A new word item, as stored. Shared by the API and the seed import.
export function newWordItem(userId, input, now) {
  return {
    pk: userPk(userId),
    sk: wordSk(input.word),
    word: input.word,
    meaning: input.meaning,
    pos: input.pos || undefined,
    example: input.example || undefined,
    tags: input.tags ?? [],
    day: input.day ?? undefined,
    exam: input.exam ?? undefined,
    status: "new",
    reviewCount: 0,
    correctStreak: 0,
    createdAt: now,
    updatedAt: now,
    nextReviewAt: now, // new words are due right away
  };
}

export function publicWord(item) {
  const { pk, sk, ...rest } = item;
  return rest;
}

export async function createWord({ userId, body, event }) {
  const input = validateWord(body, { create: true });
  const now = new Date().toISOString();
  const today = todayIn(event.headers?.["x-timezone"]);
  const item = newWordItem(userId, input, now);

  await transactWithStats(
    userId,
    (stats) => [
      { Put: { TableName: TABLE, Item: item, ConditionExpression: "attribute_not_exists(pk)" } },
      ...statsWrites(userId, { stats, today, now, totals: { totalWords: 1 }, daily: { wordsAdded: 1 }, study: true }),
    ],
    (index) =>
      index === 0 ? new HttpError(409, "WORD_EXISTS", `"${input.word}" is already in your word list`) : null
  );
  return { status: 201, body: publicWord(item) };
}

export async function listWords({ userId, query }) {
  const pk = userPk(userId);
  const names = {};
  const values = { ":pk": pk, ":prefix": "WORD#" };
  const filters = [];
  if (query.status) {
    if (!STATUSES.includes(query.status)) throw invalid(`status must be one of ${STATUSES.join(", ")}`);
    names["#status"] = "status";
    values[":status"] = query.status;
    filters.push("#status = :status");
  }
  if (query.tag) {
    names["#tags"] = "tags";
    values[":tag"] = query.tag;
    filters.push("contains(#tags, :tag)");
  }
  if (query.exam) {
    if (!EXAMS.includes(query.exam)) throw invalid(`exam must be one of ${EXAMS.join(", ")}`);
    names["#exam"] = "exam";
    values[":exam"] = query.exam;
    filters.push("#exam = :exam");
  }
  // Day range, e.g. ?dayFrom=1&dayTo=5 (either end may be left out).
  if (query.dayFrom !== undefined || query.dayTo !== undefined) {
    names["#day"] = "day";
    values[":dayFrom"] = cleanDay(query.dayFrom) ?? 1;
    values[":dayTo"] = cleanDay(query.dayTo) ?? MAX_DAY;
    filters.push("#day BETWEEN :dayFrom AND :dayTo");
  }
  const limit = Math.min(Math.max(Number(query.limit) || 200, 1), 500);

  const out = await doc.send(
    new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
      FilterExpression: filters.length ? filters.join(" AND ") : undefined,
      ExpressionAttributeNames: filters.length ? names : undefined,
      ExpressionAttributeValues: values,
      ExclusiveStartKey: decodeCursor(query.cursor, pk, "WORD#"),
      Limit: limit,
    })
  );
  return {
    body: {
      words: (out.Items ?? []).map(publicWord),
      nextCursor: encodeCursor(out.LastEvaluatedKey),
    },
  };
}

export async function loadWord(userId, word) {
  const out = await doc.send(
    new GetCommand({ TableName: TABLE, Key: { pk: userPk(userId), sk: wordSk(word) } })
  );
  return out.Item ?? null;
}

export const notFound = (word) => new HttpError(404, "NOT_FOUND", `"${word}" is not in your word list`);

export async function getWord({ userId, params }) {
  const item = await loadWord(userId, params.word);
  if (!item) throw notFound(params.word);
  return { body: publicWord(item) };
}

export async function updateWord({ userId, params, body }) {
  const input = validateWord(body, { create: false });
  const set = { updatedAt: new Date().toISOString() };
  const remove = [];
  if (input.meaning !== undefined) set.meaning = input.meaning;
  if (input.tags !== undefined) set.tags = input.tags;
  // Optional fields: empty string / null clears them.
  for (const field of ["example", "pos", "day", "exam"]) {
    if (input[field] === undefined) continue;
    if (input[field] === null || input[field] === "") remove.push(field);
    else set[field] = input[field];
  }
  if (Object.keys(set).length === 1 && !remove.length) {
    throw invalid("nothing to update: send meaning, example, pos, tags, day or exam");
  }
  try {
    const out = await doc.send(
      new UpdateCommand({
        ...buildUpdate({ pk: userPk(userId), sk: wordSk(params.word) }, { set, remove }, {
          expression: "attribute_exists(pk)",
        }),
        ReturnValues: "ALL_NEW",
      })
    );
    return { body: publicWord(out.Attributes) };
  } catch (err) {
    if (err.name === "ConditionalCheckFailedException") throw notFound(params.word);
    throw err;
  }
}

export async function deleteWord({ userId, params }) {
  const now = new Date().toISOString();
  await transactWithStats(userId, async (stats) => {
    // Read the word each attempt: its status decides whether "mastered" goes down.
    const item = await loadWord(userId, params.word);
    if (!item) throw notFound(params.word);
    return [
      {
        Delete: {
          TableName: TABLE,
          Key: { pk: item.pk, sk: item.sk },
          ConditionExpression: "#status = :status",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":status": item.status },
        },
      },
      ...statsWrites(userId, {
        stats,
        now,
        totals: { totalWords: -1, mastered: item.status === "mastered" ? -1 : 0 },
      }),
    ];
  });
  return { status: 204 };
}
