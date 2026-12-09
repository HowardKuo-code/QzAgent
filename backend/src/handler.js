// Lambda entry point (API Gateway HTTP API, payload format 2.0) and router.
// The same file runs on AWS and, through local/server.js, on this PC.
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { raw, TABLE } from "./db.js";
import { HttpError } from "./errors.js";
import { createWord, deleteWord, getWord, listWords, updateWord } from "./words.js";
import { listAnswers, recordAnswer } from "./answers.js";

export { HttpError };

// Routes are added here phase by phase (the dashboard's /stats comes next).
const routes = [
  { method: "POST", path: "/answers", fn: recordAnswer },
  { method: "GET", path: "/answers", fn: listAnswers },
  { method: "GET", path: "/health", fn: health },
  { method: "GET", path: "/words", fn: listWords },
  { method: "POST", path: "/words", fn: createWord },
  { method: "GET", path: "/words/{word}", fn: getWord },
  { method: "PUT", path: "/words/{word}", fn: updateWord },
  { method: "DELETE", path: "/words/{word}", fn: deleteWord },
];

export async function handler(event) {
  const method = event.requestContext?.http?.method ?? "GET";
  const path = event.rawPath ?? "/";
  try {
    for (const route of routes) {
      const params = matchPath(route.path, path);
      if (params && route.method === method) {
        const result = await route.fn({
          event,
          params,
          userId: getUserId(event),
          body: parseBody(event),
          query: event.queryStringParameters ?? {},
        });
        return json(result.status ?? 200, result.body);
      }
    }
    throw new HttpError(404, "NOT_FOUND", `No route for ${method} ${path}`);
  } catch (err) {
    if (err instanceof HttpError) {
      return json(err.status, { error: { code: err.code, message: err.message } });
    }
    console.error(err);
    return json(500, { error: { code: "INTERNAL", message: "Internal error" } });
  }
}

// "/words/{word}" vs "/words/apple" -> { word: "apple" }; no match -> null
export function matchPath(pattern, path) {
  const p = pattern.split("/").filter(Boolean);
  const a = path.split("/").filter(Boolean);
  if (p.length !== a.length) return null;
  const params = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith("{") && p[i].endsWith("}")) {
      params[p[i].slice(1, -1)] = decodeURIComponent(a[i]);
    } else if (p[i] !== a[i]) {
      return null;
    }
  }
  return params;
}

// On AWS the user comes from the Cognito JWT. Locally there is no sign-in,
// so local/server.js sets ALLOW_LOCAL_USER=1 and everyone is user "local".
export function getUserId(event) {
  const sub = event.requestContext?.authorizer?.jwt?.claims?.sub;
  if (sub) return sub;
  if (process.env.ALLOW_LOCAL_USER === "1") return "local";
  throw new HttpError(401, "UNAUTHORIZED", "Sign-in required");
}

function parseBody(event) {
  if (!event.body) return {};
  const text = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "BAD_JSON", "Request body is not valid JSON");
  }
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8" },
    body: body === undefined ? "" : JSON.stringify(body),
  };
}

async function health() {
  try {
    const out = await raw.send(new DescribeTableCommand({ TableName: TABLE }));
    return {
      body: {
        ok: true,
        table: TABLE,
        status: out.Table.TableStatus,
        items: out.Table.ItemCount,
      },
    };
  } catch (err) {
    throw new HttpError(503, "DB_UNAVAILABLE", `Database not reachable: ${err.name}`);
  }
}
