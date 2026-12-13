import assert from "node:assert/strict";
import { test } from "node:test";

import { GET as daily } from "../src/app/api/daily-challenge/route.ts";
import { GET as inspect } from "../src/app/api/inspect/route.ts";
import { GET as practice } from "../src/app/api/practice/route.ts";
import { createRateLimiter } from "../src/lib/rate-limit.ts";
import { mockUpstreams } from "./fixtures.mjs";

function request(route, headers = {}) {
  return new Request(`http://localhost/api/${route}`, { headers });
}

function client(route, ip) {
  return request(route, { "x-forwarded-for": ip });
}

function fill(check, route, req, limit) {
  for (let i = 0; i < limit; i++) assert.equal(check(req, route), null);
}

test("the oldest request expires independently in a rolling window", async (t) => {
  let now = 100_000;
  t.mock.method(Date, "now", () => now);
  const check = createRateLimiter();
  const req = client("inspect", "192.0.2.1");
  fill(check, "inspect", req, 1);
  now += 10_000;
  fill(check, "inspect", req, 29);
  now += 49_500;
  const limited = check(req, "inspect");
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "1");
  assert.equal(limited.headers.get("cache-control"), "no-store");
  assert.equal((await limited.json()).error.code, "RATE_LIMITED");
  assert.equal(check(client("inspect", "192.0.2.2"), "inspect"), null);
  assert.equal(check(client("practice", "192.0.2.1"), "practice"), null);
  now += 500;
  assert.equal(check(req, "inspect"), null);
  assert.equal(check(req, "inspect").headers.get("retry-after"), "10");
});

test("IP parsing uses the rightmost forwarded IP and normalizes IPv6 spellings", (t) => {
  t.mock.method(Date, "now", () => 100_000);
  const check = createRateLimiter();
  fill(check, "practice", client("practice", "192.0.2.1, 2001:0DB8:0000::1"), 20);
  assert.equal(check(client("practice", "192.0.2.2, 2001:db8::1"), "practice").status, 429);
  assert.equal(
    check(request("practice", { "x-forwarded-for": "192.0.2.2, bad", "x-real-ip": "2001:db8::1" }), "practice").status,
    429,
  );
  fill(check, "practice", client("practice", "192.0.2.3"), 20);
  assert.equal(check(client("practice", "::ffff:192.0.2.3"), "practice").status, 429);
  fill(check, "practice", request("practice"), 20);
  assert.equal(
    check(request("practice", { "x-forwarded-for": "bad", "x-real-ip": "192.0.2.3:8080" }), "practice").status,
    429,
  );
});

test("bounded storage evicts the least recently allowed client when full", (t) => {
  let now = 100_000;
  t.mock.method(Date, "now", () => now);
  const check = createRateLimiter(2);
  const a = client("practice", "192.0.2.1");
  const b = client("practice", "192.0.2.2");
  fill(check, "practice", a, 19);
  fill(check, "practice", b, 20);
  now++;
  assert.equal(check(a, "practice"), null);
  assert.equal(check(client("practice", "192.0.2.3"), "practice"), null);
  assert.equal(check(a, "practice").status, 429);
  assert.equal(check(b, "practice"), null);
  now += 60_000;
  fill(check, "practice", b, 20);
});

test("each API route applies its quota before reaching upstream work", async (t) => {
  t.mock.method(Date, "now", () => 100_000);
  const fetch = mockUpstreams(t, () => Response.json({ data: [] }));
  for (const [route, get, limit, allowedStatus] of [
    ["inspect", inspect, 30, 400],
    ["practice", practice, 20, 503],
    ["daily-challenge", daily, 60, 503],
  ]) {
    const req = client(route, "198.51.100.5");
    for (let i = 0; i < limit; i++) assert.equal((await get(req)).status, allowedStatus);
    const fetchCount = fetch.mock.callCount();
    const blocked = await get(req);
    assert.equal(blocked.status, 429, route);
    assert.equal(blocked.headers.get("retry-after"), "60");
    assert.equal(blocked.headers.get("cache-control"), "no-store");
    assert.equal((await blocked.json()).error.code, "RATE_LIMITED");
    assert.equal(fetch.mock.callCount(), fetchCount);
  }
});
