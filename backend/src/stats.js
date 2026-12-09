// Statistics counters (Arch.html §4): the STATS item (totals + streak) and one
// DAY#<date> item per day. They are updated in the same transaction as the
// word or review write, so they never drift from the real data.
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { doc, TABLE } from "./db.js";
import { addDays } from "./dates.js";

export const userPk = (userId) => `USER#${userId}`;

export async function getStats(userId) {
  const out = await doc.send(
    new GetCommand({ TableName: TABLE, Key: { pk: userPk(userId), sk: "STATS" } })
  );
  return out.Item ?? null;
}

// Streak after studying on `today`, given the stored stats.
export function nextStreak(stats, today) {
  const last = stats?.lastStudyDate;
  const current = stats?.currentStreak ?? 0;
  let next;
  if (last && last >= today) next = Math.max(current, 1); // same day (or clock/time-zone skew)
  else if (last === addDays(today, -1)) next = current + 1;
  else next = 1;
  return {
    currentStreak: next,
    longestStreak: Math.max(stats?.longestStreak ?? 0, next),
    lastStudyDate: last && last > today ? last : today,
  };
}

// Builds an UpdateItem with SET and ADD parts; zero/undefined ADD values are skipped.
export function buildUpdate(Key, { set = {}, add = {}, remove = [] }, condition) {
  const names = {};
  const values = {};
  const sets = [];
  const adds = [];
  const removes = [];
  let i = 0;
  for (const [k, v] of Object.entries(set)) {
    names[`#f${i}`] = k;
    values[`:v${i}`] = v;
    sets.push(`#f${i} = :v${i}`);
    i++;
  }
  for (const [k, v] of Object.entries(add)) {
    if (!v) continue;
    names[`#f${i}`] = k;
    values[`:v${i}`] = v;
    adds.push(`#f${i} :v${i}`);
    i++;
  }
  for (const k of remove) {
    names[`#f${i}`] = k;
    removes.push(`#f${i}`);
    i++;
  }
  const parts = [];
  if (sets.length) parts.push(`SET ${sets.join(", ")}`);
  if (adds.length) parts.push(`ADD ${adds.join(", ")}`);
  if (removes.length) parts.push(`REMOVE ${removes.join(", ")}`);
  const update = { TableName: TABLE, Key, UpdateExpression: parts.join(" "), ExpressionAttributeNames: names };
  if (Object.keys(values).length || condition?.values) {
    update.ExpressionAttributeValues = { ...values, ...condition?.values };
  }
  if (condition) {
    update.ConditionExpression = condition.expression;
    Object.assign(update.ExpressionAttributeNames, condition.names);
  }
  return update;
}

// Transaction items that apply counter changes for one action.
//   totals: deltas for the STATS item, e.g. { totalWords: 1 }
//   daily:  deltas for DAY#<today>, e.g. { wordsAdded: 1 }
//   study:  true when the action counts as studying (updates the streak)
// The STATS write is guarded by a version number, so two requests that read
// the same stats cannot both update the streak; the loser retries.
export function statsWrites(userId, { stats, today, now, totals = {}, daily = {}, study = false }) {
  const pk = userPk(userId);
  const items = [];

  const set = { updatedAt: now };
  if (study) Object.assign(set, nextStreak(stats, today));
  const condition = stats
    ? { expression: "#ver = :ver", names: { "#ver": "version" }, values: { ":ver": stats.version } }
    : { expression: "attribute_not_exists(pk)" };
  items.push({
    Update: buildUpdate({ pk, sk: "STATS" }, { set, add: { ...totals, version: 1 } }, condition),
  });

  if (Object.values(daily).some(Boolean)) {
    items.push({
      Update: buildUpdate({ pk, sk: `DAY#${today}` }, { set: { date: today, updatedAt: now }, add: daily }),
    });
  }
  return items;
}

// Runs a transaction built by `build(stats)`, retrying when another request
// changed STATS in between. `onConflict(index)` may return an error to throw
// when the condition on item `index` failed (e.g. word already exists).
export async function transactWithStats(userId, build, onConflict = () => null) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const stats = await getStats(userId);
    const items = await build(stats);
    try {
      await doc.send(new TransactWriteCommand({ TransactItems: items }));
      return;
    } catch (err) {
      if (err.name !== "TransactionCanceledException") throw err;
      const reasons = err.CancellationReasons ?? [];
      const failed = reasons.findIndex((r) => r?.Code === "ConditionalCheckFailed");
      if (failed === -1) throw err;
      const mapped = onConflict(failed);
      if (mapped) throw mapped;
      // Otherwise STATS (or the item) changed meanwhile: read again and retry.
    }
  }
  throw new Error("Transaction kept conflicting; giving up");
}
