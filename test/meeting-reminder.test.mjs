import { test } from "node:test";
import assert from "node:assert/strict";
import reminder from "../meeting-reminder/index.js";

const env = { DISCORD_WEBHOOK: "https://discord.test/webhook", DISCORD_ROLE_ID: "123" };

test("pings the role once, at 6:30 PM Eastern, in winter and in summer", async () => {
  const posted = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    posted.push(JSON.parse(init.body));
    return new Response(null, { status: 204 });
  };
  const postsAt = async (time) => {
    posted.length = 0;
    await reminder.scheduled({ scheduledTime: Date.parse(time) }, env);
    return posted.length;
  };
  try {
    assert.equal(await postsAt("2026-12-28T22:30:00Z"), 0);
    assert.equal(await postsAt("2026-12-28T23:30:00Z"), 1);
    assert.deepEqual(posted[0].allowed_mentions, { roles: ["123"] });
    assert.equal(await postsAt("2027-07-05T22:30:00Z"), 1);
    assert.equal(await postsAt("2027-07-05T23:30:00Z"), 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});
