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

test("words: validation errors", { skip }, async () => {
  let r = await call("POST", "/words", { word: "x" });
  assert.equal(r.status, 400);
  r = await call("GET", "/words", undefined, { status: "bogus" });
  assert.equal(r.status, 400);
  r = await call("GET", "/words", undefined, { cursor: "garbage" });
  assert.equal(r.status, 400);
});
