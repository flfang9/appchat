import test from "node:test";
import assert from "node:assert/strict";
import {
  constantTimeEqual,
  createSessionToken,
  sanitizeNextPath,
  verifyApiKeyHeader,
  verifySessionToken,
} from "../src/lib/auth.ts";

test("createSessionToken and verifySessionToken validate signed tokens and reject tampered or expired ones", async () => {
  const secret = "test-session-secret-123";
  const token = await createSessionToken(secret, 3600);
  assert.equal(await verifySessionToken(token, secret), true);
  assert.equal(await verifySessionToken(token, "wrong-secret"), false);
  assert.equal(await verifySessionToken(`${token}x`, secret), false);
  assert.equal(await verifySessionToken("invalid.token", secret), false);
  assert.equal(await verifySessionToken(undefined, secret), false);

  const expired = await createSessionToken(secret, -10);
  assert.equal(await verifySessionToken(expired, secret), false);
});

test("verifyApiKeyHeader checks Bearer token in constant time", () => {
  assert.equal(verifyApiKeyHeader("Bearer my-api-key", "my-api-key"), true);
  assert.equal(verifyApiKeyHeader("bearer my-api-key", "my-api-key"), true);
  assert.equal(verifyApiKeyHeader("Bearer wrong-key", "my-api-key"), false);
  assert.equal(verifyApiKeyHeader("my-api-key", "my-api-key"), false);
  assert.equal(verifyApiKeyHeader(null, "my-api-key"), false);
  assert.equal(verifyApiKeyHeader("Bearer my-api-key", ""), false);
});

test("constantTimeEqual and sanitizeNextPath prevent open redirects", () => {
  assert.equal(constantTimeEqual("abc", "abc"), true);
  assert.equal(constantTimeEqual("abc", "abcd"), false);

  assert.equal(sanitizeNextPath("/learning"), "/learning");
  assert.equal(sanitizeNextPath("/flows/flow-1?mode=simple"), "/flows/flow-1?mode=simple");
  assert.equal(sanitizeNextPath("https://evil.com"), "/dashboard");
  assert.equal(sanitizeNextPath("//evil.com/phish"), "/dashboard");
  assert.equal(sanitizeNextPath("/\\evil.com"), "/dashboard");
  assert.equal(sanitizeNextPath(null), "/dashboard");
});
