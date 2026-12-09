import { test } from "node:test";
import assert from "node:assert/strict";
import { handler, matchPath, getUserId } from "../src/handler.js";

const event = (method, rawPath, extra = {}) => ({
  version: "2.0",
  rawPath,
  requestContext: { http: { method, path: rawPath } },
  ...extra,
});

test("matchPath extracts and decodes parameters", () => {
  assert.deepEqual(matchPath("/words/{word}", "/words/caf%C3%A9"), { word: "café" });
  assert.deepEqual(matchPath("/health", "/health"), {});
  assert.equal(matchPath("/words/{word}", "/words"), null);
  assert.equal(matchPath("/words", "/stats"), null);
});

test("unknown route returns 404 JSON error", async () => {
  const res = await handler(event("GET", "/nope"));
  assert.equal(res.statusCode, 404);
  assert.equal(JSON.parse(res.body).error.code, "NOT_FOUND");
});

test("user id comes from JWT, falls back to local only when allowed", () => {
  const withJwt = event("GET", "/", {
    requestContext: { http: { method: "GET" }, authorizer: { jwt: { claims: { sub: "abc" } } } },
  });
  assert.equal(getUserId(withJwt), "abc");

  const saved = process.env.ALLOW_LOCAL_USER;
  try {
    delete process.env.ALLOW_LOCAL_USER;
    assert.throws(() => getUserId(event("GET", "/")), { status: 401 });
    process.env.ALLOW_LOCAL_USER = "1";
    assert.equal(getUserId(event("GET", "/")), "local");
  } finally {
    if (saved === undefined) delete process.env.ALLOW_LOCAL_USER;
    else process.env.ALLOW_LOCAL_USER = saved;
  }
});
