import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import worker, { toEmbed } from "../src/index.js";

const SECRET = "test-secret";
const env = { LINEAR_WEBHOOK_SECRET: SECRET, DISCORD_WEBHOOK_URL: "https://discord.test/webhook" };

function signedRequest(payload, { secret = SECRET, timestamp = Date.now() } = {}) {
  const body = JSON.stringify({ ...payload, webhookTimestamp: timestamp });
  const sig = createHmac("sha256", secret).update(body).digest("hex");
  return new Request("https://relay.test/", { method: "POST", body, headers: { "Linear-Signature": sig } });
}

async function run(request) {
  const posted = [];
  const pending = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    posted.push({ url, body: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };
  try {
    const res = await worker.fetch(request, env, { waitUntil: (p) => pending.push(p) });
    await Promise.all(pending);
    return { status: res.status, posted };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const actor = { name: "alice" };
const issue = { identifier: "ABC-24", title: "Decide on visual style/vibe" };
const url = "https://linear.app/acme/issue/ABC-24/decide-on-visual-stylevibe";

test("new issue posts with status and assignee fields", async () => {
  const { status, posted } = await run(
    signedRequest({ action: "create", type: "Issue", actor, url, data: { ...issue, state: { name: "Backlog" }, assignee: { name: "Bob" } } }),
  );
  assert.equal(status, 200);
  assert.equal(posted.length, 1);
  const embed = posted[0].body.embeds[0];
  assert.equal(embed.title, "ABC-24 Decide on visual style/vibe");
  assert.deepEqual(embed.fields.map((f) => f.value), ["Backlog", "Bob"]);
});

test("status and assignee change in one update", () => {
  const embed = toEmbed({
    action: "update", type: "Issue", actor, url,
    data: { ...issue, state: { name: "In Progress" }, assignee: null },
    updatedFrom: { stateId: "old", assigneeId: "someone" },
  });
  assert.equal(embed.description, "alice moved it to **In Progress**\nalice unassigned it");
});

test("other field edits are ignored", async () => {
  const { status, posted } = await run(
    signedRequest({ action: "update", type: "Issue", actor, url, data: issue, updatedFrom: { title: "old title" } }),
  );
  assert.equal(status, 200);
  assert.equal(posted.length, 0);
});

test("comment uses identifier from the URL when the issue object is missing", () => {
  const embed = toEmbed({
    action: "create", type: "Comment", actor,
    url: "https://linear.app/acme/issue/ABC-16/gather-sources#comment-abc",
    data: { body: "x".repeat(700), issueId: "123" },
  });
  assert.equal(embed.title, "alice commented on ABC-16");
  assert.equal(embed.description.length, 600);
});

test("bad signature is rejected", async () => {
  const { status, posted } = await run(signedRequest({ action: "create", type: "Issue", data: issue }, { secret: "wrong" }));
  assert.equal(status, 401);
  assert.equal(posted.length, 0);
});

test("stale delivery is rejected", async () => {
  const { status } = await run(signedRequest({ action: "create", type: "Issue", data: issue }, { timestamp: Date.now() - 5 * 60 * 1000 }));
  assert.equal(status, 401);
});
