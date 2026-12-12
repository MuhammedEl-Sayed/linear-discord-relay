import { test } from "node:test";
import assert from "node:assert/strict";
import { DiscordGateway, findTicketIds, issuesQuery, replyFor } from "../src/bot.js";

const keys = ["LON"];

test("finds ticket IDs in plain text, case-insensitive, deduped", () => {
  assert.deepEqual(findTicketIds("can you look at LON-12 and lon-7? also LON-12 again", keys), ["LON-12", "LON-7"]);
});

test("ignores unknown teams, code, URLs and lookalikes", () => {
  const text = [
    "COVID-19 and UTF-8",
    "`LON-1` and ```\nLON-2\n```",
    "https://linear.app/longrest/issue/LON-3/some-slug",
    "XLON-4 LON-5x LON-6-b",
  ].join("\n");
  assert.deepEqual(findTicketIds(text, keys), []);
});

test("caps at five links", () => {
  assert.equal(findTicketIds("LON-1 LON-2 LON-3 LON-4 LON-5 LON-6", keys).length, 5);
});

test("no team keys configured means no matches", () => {
  assert.deepEqual(findTicketIds("LON-1", []), []);
});

test("query aliases one lookup per ID", () => {
  const q = issuesQuery(["LON-1", "LON-2"]);
  assert.match(q, /i0: issue\(id: "LON-1"\)/);
  assert.match(q, /i1: issue\(id: "LON-2"\)/);
});

test("reply links each issue, replies without pinging", () => {
  const reply = replyFor("99", [
    { identifier: "LON-12", title: "Fix *the* thing", url: "https://linear.app/x/issue/LON-12", state: { name: "In Progress" }, assignee: { name: "Bob" } },
    { identifier: "LON-7", title: "Backlog item", url: "https://linear.app/x/issue/LON-7", state: { name: "Backlog" }, assignee: null },
  ]);
  assert.equal(
    reply.embeds[0].description,
    "[**LON-12** Fix \\*the\\* thing](https://linear.app/x/issue/LON-12) — In Progress · Bob\n" +
      "[**LON-7** Backlog item](https://linear.app/x/issue/LON-7) — Backlog",
  );
  assert.equal(reply.message_reference.message_id, "99");
  assert.deepEqual(reply.allowed_mentions, { parse: [], replied_user: false });
});

async function withFetch(handler, fn) {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : null, headers: init?.headers });
    return handler(url);
  };
  try {
    await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
  return calls;
}

const env = { DISCORD_BOT_TOKEN: "bot-token", LINEAR_API_KEY: "lin_key", LINEAR_TEAM_KEYS: "LON" };

test("a Discord message with a ticket ID gets a reply in the same channel", async () => {
  const gw = new DiscordGateway({}, env);
  const calls = await withFetch(
    (url) =>
      url.includes("linear.app")
        ? Response.json({
            data: { i0: { identifier: "LON-12", title: "Thing", url: "https://linear.app/x/issue/LON-12", state: { name: "Todo" } }, i1: null },
            errors: [{ message: "Entity not found" }],
          })
        : new Response("{}", { status: 200 }),
    () => gw.onDiscordMessage({ id: "m1", channel_id: "c1", author: { id: "u1" }, content: "LON-12 and LON-999" }),
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers.Authorization, "lin_key");
  assert.equal(calls[1].url, "https://discord.com/api/v10/channels/c1/messages");
  assert.equal(calls[1].headers.Authorization, "Bot bot-token");
  assert.match(calls[1].body.embeds[0].description, /^\[\*\*LON-12\*\* Thing\]/);
});

test("bots, webhooks, itself and messages without IDs are ignored", async () => {
  const gw = new DiscordGateway({}, env);
  const calls = await withFetch(
    () => new Response("{}"),
    async () => {
      await gw.onDiscordMessage({ id: "m1", channel_id: "c1", author: { id: "b", bot: true }, content: "LON-12" });
      await gw.onDiscordMessage({ id: "m3", channel_id: "c1", webhook_id: "w1", author: { id: "w1" }, content: "LON-12" });
      gw.botUserId = "me";
      await gw.onDiscordMessage({ id: "m4", channel_id: "c1", author: { id: "me" }, content: "LON-12" });
      await gw.onDiscordMessage({ id: "m2", channel_id: "c1", author: { id: "u1" }, content: "no tickets here" });
    },
  );
  assert.equal(calls.length, 0);
});

test("nothing is posted when no ticket exists", async () => {
  const gw = new DiscordGateway({}, env);
  const calls = await withFetch(
    () => Response.json({ data: { i0: null }, errors: [{ message: "Entity not found" }] }),
    () => gw.onDiscordMessage({ id: "m1", channel_id: "c1", author: { id: "u1" }, content: "LON-999" }),
  );
  assert.equal(calls.length, 1);
});

test("gateway hello identifies with message intents and starts heartbeats", () => {
  const gw = new DiscordGateway({}, env);
  const sent = [];
  gw.ws = { send: (m) => sent.push(JSON.parse(m)), close() {} };
  gw.onMessage(JSON.stringify({ op: 10, d: { heartbeat_interval: 41250 } }));
  assert.equal(sent[0].op, 2);
  assert.equal(sent[0].d.token, "bot-token");
  assert.equal(sent[0].d.intents, (1 << 9) | (1 << 15));
  assert.ok(gw.heartbeat);
  gw.reset();
});
