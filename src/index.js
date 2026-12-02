// Posts new issues, status changes, assignee changes and new comments to Discord.
// Secrets: LINEAR_WEBHOOK_SECRET, DISCORD_WEBHOOK_URL.
// The ticket-link bot lives in bot.js; the cron below keeps its connection open.

export { DiscordGateway } from "./bot.js";

const MAX_AGE_MS = 60 * 1000;
const COLORS = { created: 0x4cb782, status: 0x26b5ce, assignee: 0x9b59b6, comment: 0x95a5a6 };

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") return new Response("Not found", { status: 404 });

    const raw = await request.text();
    const ok = await verifySignature(raw, request.headers.get("Linear-Signature"), env.LINEAR_WEBHOOK_SECRET);
    if (!ok) return new Response("Bad signature", { status: 401 });

    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return new Response("Bad JSON", { status: 400 });
    }
    if (Math.abs(Date.now() - Number(payload.webhookTimestamp)) > MAX_AGE_MS) {
      return new Response("Stale delivery", { status: 401 });
    }

    const embed = toEmbed(payload);
    // Linear gives up after 5 seconds, so answer first and post in the background.
    if (embed) ctx.waitUntil(postToDiscord(env.DISCORD_WEBHOOK_URL, embed));
    return new Response("OK");
  },

  async scheduled(event, env) {
    const gateway = env.GATEWAY.get(env.GATEWAY.idFromName("main"));
    await gateway.fetch("https://gateway/ensure");
  },
};

export function toEmbed({ action, type, data = {}, updatedFrom = {}, actor, url }) {
  const who = actor?.name ?? "Someone";

  if (type === "Issue") {
    const heading = `${data.identifier ?? ""} ${data.title ?? ""}`.trim() || "Issue";

    if (action === "create") {
      const fields = [
        field("Status", data.state?.name),
        field("Assignee", data.assignee?.name),
        field("Project", data.project?.name),
      ].filter(Boolean);
      return { title: heading, url, color: COLORS.created, description: `New issue from ${who}`, fields };
    }

    if (action === "update") {
      const lines = [];
      if ("stateId" in updatedFrom) {
        lines.push(data.state?.name ? `${who} moved it to **${data.state.name}**` : `${who} changed the status`);
      }
      if ("assigneeId" in updatedFrom) {
        lines.push(data.assignee?.name ? `${who} assigned it to **${data.assignee.name}**` : `${who} unassigned it`);
      }
      if (lines.length === 0) return null;
      const color = "stateId" in updatedFrom ? COLORS.status : COLORS.assignee;
      return { title: heading, url, color, description: lines.join("\n") };
    }
    return null;
  }

  if (type === "Comment" && action === "create") {
    const identifier = data.issue?.identifier ?? identifierFromUrl(url);
    const issueTitle = data.issue?.title ? ` ${data.issue.title}` : "";
    return {
      title: `${who} commented on ${identifier ?? "an issue"}${issueTitle}`,
      url,
      color: COLORS.comment,
      description: truncate(data.body ?? "", 600),
    };
  }

  return null;
}

function field(name, value) {
  return value ? { name, value, inline: true } : null;
}

function identifierFromUrl(url) {
  return url?.match(/\/issue\/([A-Z0-9]+-\d+)/i)?.[1]?.toUpperCase() ?? null;
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

async function postToDiscord(webhookUrl, embed) {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "Linear", embeds: [embed], allowed_mentions: { parse: [] } }),
  });
  if (!res.ok) console.error("Discord rejected the message", res.status, await res.text());
}

export async function verifySignature(raw, signatureHex, secret) {
  if (!signatureHex || !secret) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const expected = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signatureHex.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signatureHex.charCodeAt(i);
  return diff === 0;
}
