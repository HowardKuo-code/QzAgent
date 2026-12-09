// npm run seed: import seed/tw-hs-7000.json (學測 + 指考 word list) into the
// local database for user "local". Words that already exist are left alone,
// so running it twice is safe and your own edits are kept.
// Importing does not count as studying: only the total word count changes.
import fs from "node:fs";
import path from "node:path";
import { ROOT, DB_PORT } from "./paths.js";

process.env.DYNAMO_ENDPOINT ??= `http://localhost:${DB_PORT}`;

const { doc, raw, TABLE } = await import("../backend/src/db.js");
const { newWordItem, validateWord } = await import("../backend/src/words.js");
const { buildUpdate, userPk } = await import("../backend/src/stats.js");
const { PutCommand, UpdateCommand } = await import("@aws-sdk/lib-dynamodb");
const { ensureTable } = await import("./ensureTable.js");

const USER = "local";
const file = path.join(ROOT, "seed", "tw-hs-7000.json");
const entries = JSON.parse(fs.readFileSync(file, "utf8"));

if (!(await ensureTable(raw, TABLE))) process.exit(1);

const now = new Date().toISOString();
let created = 0;
let skipped = 0;
let next = 0;

async function worker() {
  while (next < entries.length) {
    const e = entries[next++];
    const item = newWordItem(USER, validateWord({ ...e, tags: [] }, { create: true }), now);
    try {
      await doc.send(
        new PutCommand({ TableName: TABLE, Item: item, ConditionExpression: "attribute_not_exists(pk)" })
      );
      created++;
    } catch (err) {
      if (err.name !== "ConditionalCheckFailedException") throw err;
      skipped++;
    }
    if ((created + skipped) % 500 === 0) console.log(`  ${created + skipped} / ${entries.length}`);
  }
}

console.log(`Importing ${entries.length} words from seed/tw-hs-7000.json ...`);
await Promise.all(Array.from({ length: 20 }, worker));

if (created) {
  // Keep the STATS total in step; bump version so concurrent API writes retry.
  await doc.send(
    new UpdateCommand(
      buildUpdate({ pk: userPk(USER), sk: "STATS" }, { set: { updatedAt: now }, add: { totalWords: created, version: 1 } })
    )
  );
}
console.log(`Done: ${created} added, ${skipped} already there.`);
