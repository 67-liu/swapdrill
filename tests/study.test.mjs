import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { POST } from "../src/app/api/study/route.ts";
import { configureStudyStore } from "../src/lib/study.ts";
import { studyWriter } from "../deploy/d1.mjs";

const entry = {
  id: crypto.randomUUID(), example: true, comparison: false, seconds: 35,
  experience: "team", assistance: "stopped", obstacle: "loading",
  takeaway: "unsure", consent: true, share: false,
};
function send(update, origin = "https://test.local") {
  return POST(new Request("https://test.local/api/study", {
    method: "POST", headers: { "Content-Type": "application/json", origin },
    body: JSON.stringify({ ...entry, ...update }),
  }));
}
test("study requires consent, valid choices and same origin, and rejects extra metadata", async () => {
  for (const update of [{ consent: false }, { share: "on" }, { seconds: -1 }, { example: 1 }, { address: "forbidden" }, { experience: "unknown" }]) {
    assert.equal((await send(update)).status, 400);
  }
  assert.equal((await send({}, "https://elsewhere.local")).status, 403);
  assert.equal((await send({})).status, 503);
});
test("a private, unfinished test persists once on retry using the real D1 migration", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync("deploy/drizzle").filter(s => s.endsWith(".sql")).sort()) {
      db.exec(readFileSync("deploy/drizzle/" + file, "utf8"));
    }
    configureStudyStore(studyWriter({ prepare: sql => ({
      bind: (...args) => ({ run: () => db.prepare(sql).run(...args) }),
    }) }));
    for (let i = 0; i < 2; i++) assert.deepEqual(await (await send({})).json(), { saved: true });
    const rows = db.prepare("select * from study_responses").all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].comparison, 0);
    assert.equal(rows[0].share, 0);
    assert.equal(rows[0].experience, "team");
    assert.equal(rows[0].seconds, 35);
    assert.equal(db.prepare("select count(*) as n from sessions").get().n, 0);
  } finally {
    configureStudyStore(undefined);
    db.close();
  }
});
