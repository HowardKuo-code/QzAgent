// npm run dev: local stand-in for S3/CloudFront + API Gateway + Lambda.
//   /api/*      -> builds an API Gateway HTTP API (v2) event, calls backend handler
//   everything else -> static files from frontend/
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { FRONTEND_DIR, DB_PORT } from "./paths.js";

// Must be set before the backend modules load (db.js reads them on import).
process.env.DYNAMO_ENDPOINT ??= `http://localhost:${DB_PORT}`;
process.env.ALLOW_LOCAL_USER = "1";

const { handler } = await import("../backend/src/handler.js");
const { raw, TABLE } = await import("../backend/src/db.js");
const { DescribeTableCommand, CreateTableCommand } = await import("@aws-sdk/client-dynamodb");
const { tableDefinition } = await import("./tableDef.js");

const PORT = Number(process.env.PORT) || 3000;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

async function ensureTable() {
  try {
    await raw.send(new DescribeTableCommand({ TableName: TABLE }));
    console.log(`Table ${TABLE} found.`);
  } catch (err) {
    if (err.name === "ResourceNotFoundException") {
      await raw.send(new CreateTableCommand(tableDefinition(TABLE)));
      console.log(`Table ${TABLE} created.`);
    } else {
      console.warn(
        `⚠ Cannot reach DynamoDB Local at ${process.env.DYNAMO_ENDPOINT} (${err.name}).\n` +
          `  Start it in another window with: npm run db, then restart npm run dev.`
      );
    }
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handleApi(req, res, url) {
  const rawPath = url.pathname.slice("/api".length) || "/";
  const query = Object.fromEntries(url.searchParams);
  const body = await readBody(req);
  const event = {
    version: "2.0",
    routeKey: "$default",
    rawPath,
    rawQueryString: url.search.slice(1),
    queryStringParameters: Object.keys(query).length ? query : undefined,
    headers: req.headers, // Node already lower-cases header names, like API Gateway
    body: body || undefined,
    isBase64Encoded: false,
    requestContext: {
      http: { method: req.method, path: rawPath, sourceIp: req.socket.remoteAddress },
      timeEpoch: Date.now(),
    },
  };
  const result = await handler(event);
  res.writeHead(result.statusCode, result.headers ?? {});
  res.end(result.body ?? "");
  console.log(`${req.method} ${url.pathname} -> ${result.statusCode}`);
}

async function serveStatic(res, url) {
  const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const file = path.join(FRONTEND_DIR, rel);
  if (!file.startsWith(FRONTEND_DIR + path.sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, {
      "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(res, url);
    }
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

await ensureTable();
// 127.0.0.1 only: there is no sign-in locally, so don't expose it to the network.
server.listen(PORT, "127.0.0.1", () => {
  console.log(`QzAgent running at http://localhost:${PORT}`);
});
