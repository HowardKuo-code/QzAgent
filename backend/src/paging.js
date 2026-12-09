// Opaque paging cursor for DynamoDB's LastEvaluatedKey.
import { HttpError } from "./errors.js";

export function encodeCursor(key) {
  return key ? Buffer.from(JSON.stringify(key)).toString("base64url") : null;
}

// Only accepts keys inside the caller's own partition and item type, so a
// cursor can never be used to read someone else's data.
// `extra` lists index key attributes to keep (e.g. for a GSI query).
export function decodeCursor(cursor, pk, skPrefix, extra = []) {
  if (!cursor) return undefined;
  try {
    const key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (key?.pk === pk && typeof key.sk === "string" && key.sk.startsWith(skPrefix)) {
      const out = { pk: key.pk, sk: key.sk };
      for (const k of extra) if (k in key) out[k] = key[k];
      return out;
    }
  } catch {
    // fall through
  }
  throw new HttpError(400, "VALIDATION", "invalid cursor");
}
