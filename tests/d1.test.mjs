import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { d1Store } from "../deploy/d1.mjs";

test("two isolates share a single locked run, preserve expiry and purge stale runs", async (t) => {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL("../deploy/drizzle/0000_dear_karen_page.sql", import.meta.url), "utf8"));
  const db = {
    prepare(sql) {
      return {
        bind(...params) {
          const stmt = sqlite.prepare(sql);
          return {
            run: async () => ({ meta: stmt.run(...params) }),
            first: async (col) => stmt.get(...params)?.[col] ?? null,
          };
        },
      };
    },
    batch: async (statements) => Promise.all(statements.map((s) => s.run())),
  };
  const one = d1Store(db),
    two = d1Store(db);
  const now = Date.now();
  await Promise.all([one.publishDaily("date", "set-a", now + 10000), two.publishDaily("date", "set-b", now + 10000)]);
  assert.equal(await two.get("date"), "set-a");
  assert.equal(await one.get("date"), "set-a");
  await one.create("id", "before", now + 10000);
  assert.equal(await two.get("id"), "before");
  assert.equal(await two.update("id", "before", "after"), true);
  assert.equal(await one.update("id", "before", "late"), false);
  assert.equal(await one.get("id"), "after");
  t.mock.method(Date, "now", () => now + 10001);
  assert.equal(await two.get("id"), null);
  assert.equal(await two.update("id", "after", "late"), false);
  await two.create("new", "b", now + 20000);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM sessions").get().n, 1);
});
