// Discord bot that replies with a link when someone types a ticket ID like LON-12.
// A Durable Object holds the gateway connection; the Worker's cron re-opens it if it drops.
// Secrets: DISCORD_BOT_TOKEN, LINEAR_API_KEY. Var: LINEAR_TEAM_KEYS (comma-separated).

const API = "https://discord.com/api/v10";
const INTENTS = (1 << 9) | (1 << 15); // GUILD_MESSAGES, MESSAGE_CONTENT
const MAX_LINKS = 5;
const STATE_COLOR = 0x5e6ad2;

export class DiscordGateway {
  constructor(state, env) {
    this.env = env;
    this.ws = null;
    this.heartbeat = null;
    this.seq = null;
    this.acked = true;
    this.botUserId = null;
  }

  async fetch() {
    if (!this.env.DISCORD_BOT_TOKEN || !this.env.LINEAR_API_KEY) return new Response("Bot not configured");
    if (!this.ws) await this.connect();
    return new Response(this.ws ? "connected" : "connect failed");
  }

  async connect() {
    try {
      const res = await fetch("https://gateway.discord.gg/?v=10&encoding=json", { headers: { Upgrade: "websocket" } });
      const ws = res.webSocket;
      if (!ws) throw new Error(`gateway upgrade failed: ${res.status}`);
      ws.accept();
      this.ws = ws;
      this.seq = null;
      // Events from an old socket must not tear down its replacement.
      ws.addEventListener("message", (e) => this.ws === ws && this.onMessage(e.data));
      ws.addEventListener("close", (e) => this.ws === ws && this.reset(`closed ${e.code} ${e.reason}`));
      ws.addEventListener("error", () => this.ws === ws && this.reset("socket error"));
    } catch (err) {
      console.error("Gateway connect failed", err);
      this.reset();
    }
  }

  reset(reason) {
    if (reason) console.log("Gateway reset:", reason);
    clearInterval(this.heartbeat);
    this.heartbeat = null;
    try {
      this.ws?.close(1000);
    } catch {}
    this.ws = null;
  }

  send(op, d) {
    this.ws?.send(JSON.stringify({ op, d }));
  }

  onMessage(raw) {
    const { op, d, s, t } = JSON.parse(raw);
    if (s != null) this.seq = s;

    if (op === 10) {
      this.acked = true;
      this.heartbeat = setInterval(() => {
        // No ack since the last beat means the connection is dead.
        if (!this.acked) return this.reset("missed heartbeat ack");
        this.acked = false;
        this.send(1, this.seq);
      }, d.heartbeat_interval);
      this.send(2, {
        token: this.env.DISCORD_BOT_TOKEN,
        intents: INTENTS,
        properties: { os: "linux", browser: "linear-discord-relay", device: "linear-discord-relay" },
      });
    } else if (op === 11) {
      this.acked = true;
    } else if (op === 1) {
      this.send(1, this.seq);
    } else if (op === 7 || op === 9) {
      // Reconnect / invalid session. The next cron tick opens a fresh session.
      this.reset(`op ${op}`);
    } else if (op === 0 && t === "READY") {
      this.botUserId = d.user.id;
    } else if (op === 0 && t === "MESSAGE_CREATE") {
      this.onDiscordMessage(d).catch((err) => console.error("Reply failed", err));
    }
  }

  async onDiscordMessage(msg) {
    // Skip bots, webhooks (including this relay's own posts) and ourselves.
    if (msg.author?.bot || msg.webhook_id || msg.author?.id === this.botUserId) return;
    const ids = findTicketIds(msg.content, teamKeys(this.env));
    if (ids.length === 0) return;

    const issues = await fetchIssues(ids, this.env.LINEAR_API_KEY);
    if (issues.length === 0) return;

    const res = await fetch(`${API}/channels/${msg.channel_id}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${this.env.DISCORD_BOT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(replyFor(msg.id, issues)),
    });
    if (!res.ok) console.error("Discord rejected the reply", res.status, await res.text());
  }
}

function teamKeys(env) {
  return (env.LINEAR_TEAM_KEYS ?? "")
    .split(",")
    .map((k) => k.trim().toUpperCase())
    .filter(Boolean);
}

// Ticket IDs in plain text. Skips code, URLs (already links) and unknown team keys.
export function findTicketIds(content, keys) {
  if (!content || keys.length === 0) return [];
  const text = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  const pattern = new RegExp(`(?<![\\w-])(${keys.map(escapeRegex).join("|")})-(\\d+)(?![\\w-])`, "gi");
  const ids = new Set();
  for (const [, key, num] of text.matchAll(pattern)) {
    ids.add(`${key.toUpperCase()}-${Number(num)}`);
    if (ids.size === MAX_LINKS) break;
  }
  return [...ids];
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function issuesQuery(ids) {
  const fields = "identifier title url state { name } assignee { name }";
  return `query { ${ids.map((id, i) => `i${i}: issue(id: ${JSON.stringify(id)}) { ${fields} }`).join(" ")} }`;
}

async function fetchIssues(ids, apiKey) {
  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ query: issuesQuery(ids) }),
  });
  // Missing tickets come back as errors next to the found ones, so keep whatever data there is.
  const body = await res.json().catch(() => ({}));
  if (!body.data) {
    console.error("Linear lookup failed", res.status, JSON.stringify(body.errors ?? body));
    return [];
  }
  return ids.map((_, i) => body.data[`i${i}`]).filter(Boolean);
}

export function replyFor(messageId, issues) {
  const lines = issues.map((issue) => {
    const meta = [issue.state?.name, issue.assignee?.name].filter(Boolean).join(" · ");
    return `[**${issue.identifier}** ${escapeMarkdown(issue.title)}](${issue.url})${meta ? ` — ${meta}` : ""}`;
  });
  return {
    embeds: [{ color: STATE_COLOR, description: lines.join("\n") }],
    message_reference: { message_id: messageId, fail_if_not_exists: false },
    allowed_mentions: { parse: [], replied_user: false },
  };
}

function escapeMarkdown(text) {
  return text.replace(/([\\*_~`|[\]])/g, "\\$1");
}
