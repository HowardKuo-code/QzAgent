// Runs the words API against DynamoDB Local, in a separate throw-away table.
// Skipped when DynamoDB Local is not running (start it with: npm run db).
import { test, after } from "node:test";
import assert from "node:assert/strict";

process.env.DYNAMO_ENDPOINT ??= "http://localhost:8000";
process.env.TABLE_NAME = `VocabStudyTest${Date.now()}`;
process.env.ALLOW_LOCAL_USER = "1";

const { handler } = await import("../src/handler.js");
const { raw, TABLE } = await import("../src/db.js");
const { CreateTableCommand, DeleteTableCommand, ListTablesCommand } = await import(
  "@aws-sdk/client-dynamodb"
);
const { tableDefinition } = await import("../../local/tableDef.js");

let dbUp = true;
try {
  await raw.send(new ListTablesCommand({}));
  await raw.send(new CreateTableCommand(tableDefinition(TABLE)));
} catch {
  dbUp = false;
}
after(async () => {
  if (dbUp) await raw.send(new DeleteTableCommand({ TableName: TABLE }));
});

const call = async (method, path, body, query) => {
  const res = await handler({
    version: "2.0",
    rawPath: path,
    queryStringParameters: query,
    headers: { "x-timezone": "Asia/Taipei" },
    body: body === undefined ? undefined : JSON.stringify(body),
    requestContext: { http: { method, path } },
  });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
};

const skip = dbUp ? false : "DynamoDB Local is not running (npm run db)";

test("words: create, duplicate, list, get, update, delete, stats", { skip }, async () => {
  let r = await call("POST", "/words", { word: "Apple", meaning: "蘋果", tags: ["fruit"] });
  assert.equal(r.status, 201);
  assert.equal(r.body.status, "new");
  assert.equal(r.body.pk, undefined); // keys are not exposed

  r = await call("POST", "/words", { word: "apple", meaning: "again" });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, "WORD_EXISTS");

  r = await call("POST", "/words", { word: "run", meaning: "跑" });
  assert.equal(r.status, 201);

  r = await call("GET", "/words");
  assert.deepEqual(r.body.words.map((w) => w.word).sort(), ["Apple", "run"]);

  r = await call("GET", "/words", undefined, { tag: "fruit" });
  assert.deepEqual(r.body.words.map((w) => w.word), ["Apple"]);

  r = await call("GET", "/words/APPLE");
  assert.equal(r.status, 200);
  assert.equal(r.body.meaning, "蘋果");

  r = await call("PUT", "/words/apple", { meaning: "蘋果；蘋果公司", example: "An apple a day." });
  assert.equal(r.status, 200);
  assert.equal(r.body.example, "An apple a day.");

  r = await call("PUT", "/words/apple", { example: "" });
  assert.equal(r.body.example, undefined);

  r = await call("PUT", "/words/nope", { meaning: "x" });
  assert.equal(r.status, 404);

  r = await call("DELETE", "/words/run");
  assert.equal(r.status, 204);
  r = await call("DELETE", "/words/run");
  assert.equal(r.status, 404);

  const { GetCommand, QueryCommand } = await import("@aws-sdk/lib-dynamodb");
  const { doc } = await import("../src/db.js");
  const stats = (await doc.send(new GetCommand({ TableName: TABLE, Key: { pk: "USER#local", sk: "STATS" } }))).Item;
  assert.equal(stats.totalWords, 1);
  assert.equal(stats.currentStreak, 1);
  const days = await doc.send(
    new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: "pk = :pk AND begins_with(sk, :d)",
      ExpressionAttributeValues: { ":pk": "USER#local", ":d": "DAY#" },
    })
  );
  assert.equal(days.Items.length, 1);
  assert.equal(days.Items[0].wordsAdded, 2); // deletes don't rewrite history
});

test("words: day / exam fields and filters", { skip }, async () => {
  await call("POST", "/words", { word: "d1", meaning: "m", day: 1, exam: "gsat" });
  await call("POST", "/words", { word: "d5", meaning: "m", day: 5, exam: "gsat" });
  await call("POST", "/words", { word: "d120", meaning: "m", day: 120, exam: "ast" });

  let r = await call("GET", "/words", undefined, { dayFrom: "1", dayTo: "5" });
  assert.deepEqual(r.body.words.map((w) => w.word).sort(), ["d1", "d5"]);
  r = await call("GET", "/words", undefined, { exam: "ast" });
  assert.deepEqual(r.body.words.map((w) => w.word), ["d120"]);

  r = await call("PUT", "/words/d5", { day: 6 });
  assert.equal(r.body.day, 6);
  r = await call("PUT", "/words/d5", { day: null, exam: "" });
  assert.equal(r.body.day, undefined);
  assert.equal(r.body.exam, undefined);
});

test("answers: spell / choice / self, schedule, stats, history", { skip }, async () => {
  await call("POST", "/words", { word: "achieve(ment)", meaning: "達到", day: 2, exam: "gsat" });

  let r = await call("POST", "/answers", { word: "achieve(ment)", mode: "spell", answer: "Achievement", durationMs: 3200 });
  assert.equal(r.status, 201);
  assert.equal(r.body.answer.correct, true);
  assert.equal(r.body.answer.day, 2);
  assert.equal(r.body.answer.durationMs, 3200);
  assert.equal(r.body.word.correctStreak, 1);
  assert.equal(r.body.word.status, "learning");

  r = await call("POST", "/answers", { word: "achieve(ment)", mode: "choice", answer: "錯的意思" });
  assert.equal(r.body.answer.correct, false);
  assert.equal(r.body.answer.expected, "達到");
  assert.equal(r.body.word.correctStreak, 0);

  r = await call("POST", "/answers", { word: "achieve(ment)", mode: "self", correct: true });
  assert.equal(r.body.answer.answer, "remembered");

  r = await call("POST", "/answers", { word: "nope", mode: "self", correct: true });
  assert.equal(r.status, 404);
  r = await call("POST", "/answers", { word: "achieve(ment)", mode: "spell" });
  assert.equal(r.status, 400);

  r = await call("GET", "/words/achieve(ment)");
  assert.equal(r.body.reviewCount, 3);

  r = await call("GET", "/answers", undefined, { word: "achieve(ment)" });
  assert.equal(r.body.answers.length, 3);
  assert.deepEqual(r.body.answers.map((a) => a.mode), ["self", "choice", "spell"]); // newest first
  assert.equal(r.body.answers[0].pk, undefined);

  r = await call("GET", "/answers", undefined, { from: "2000-01-01", to: "2000-01-02" });
  assert.equal(r.body.answers.length, 0);
  r = await call("GET", "/answers", undefined, { from: "not a date" });
  assert.equal(r.status, 400);
});

test("answers: en-zh / zh-en multiple choice update only the question word", { skip }, async () => {
  await call("POST", "/words", { word: "cat", meaning: "貓", day: 3 });
  await call("POST", "/words", { word: "dog", meaning: "狗", day: 3 });

  // zh-en: shown 貓, picked "dog" (wrong). Only "cat" is updated.
  let r = await call("POST", "/answers", { word: "cat", mode: "zh-en", answer: "dog" });
  assert.equal(r.status, 201);
  assert.equal(r.body.answer.correct, false);
  assert.equal(r.body.answer.expected, "cat");
  assert.equal(r.body.answer.word, "cat");
  assert.equal(r.body.word.word, "cat");
  assert.equal(r.body.word.status, "learning");

  r = await call("GET", "/words/dog");
  assert.equal(r.body.reviewCount, 0);
  assert.equal(r.body.status, "new");

  // zh-en correct, then en-zh correct and wrong.
  r = await call("POST", "/answers", { word: "cat", mode: "zh-en", answer: "cat" });
  assert.equal(r.body.answer.correct, true);
  r = await call("POST", "/answers", { word: "dog", mode: "en-zh", answer: "狗" });
  assert.equal(r.body.answer.correct, true);
  assert.equal(r.body.answer.expected, "狗");
  r = await call("POST", "/answers", { word: "dog", mode: "en-zh", answer: "貓" });
  assert.equal(r.body.answer.correct, false);

  r = await call("GET", "/words/cat");
  assert.equal(r.body.reviewCount, 2);
  assert.equal(r.body.correctStreak, 1);
  r = await call("GET", "/words/dog");
  assert.equal(r.body.reviewCount, 2);
  assert.equal(r.body.correctStreak, 0);
});

test("words: validation errors", { skip }, async () => {
  let r = await call("POST", "/words", { word: "x" });
  assert.equal(r.status, 400);
  r = await call("GET", "/words", undefined, { status: "bogus" });
  assert.equal(r.status, 400);
  r = await call("GET", "/words", undefined, { cursor: "garbage" });
  assert.equal(r.status, 400);
});
