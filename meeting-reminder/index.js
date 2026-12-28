// Pings a Discord role an hour before the weekly meeting. Deploys as its own Worker, separate from the relay.
// Secret: DISCORD_WEBHOOK.

const HOUR_MS = 60 * 60 * 1000;
const REMINDER_HOUR_EASTERN = 18;

const easternHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });

export default {
  async scheduled({ scheduledTime }, env) {
    if (Number(easternHour.format(scheduledTime)) !== REMINDER_HOUR_EASTERN) return;
    if (!env.DISCORD_WEBHOOK || !env.DISCORD_ROLE_ID) throw new Error("DISCORD_WEBHOOK or DISCORD_ROLE_ID is not set, so nobody was pinged");

    // Discord shows <t:...> in each reader's own time zone.
    const meeting = Math.floor((scheduledTime + HOUR_MS) / 1000);
    const res = await fetch(env.DISCORD_WEBHOOK, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `<@&${env.DISCORD_ROLE_ID}> Weekly meeting today at 7:30 PM EST (<t:${meeting}:t> your time).`,
        allowed_mentions: { roles: [env.DISCORD_ROLE_ID] },
      }),
    });
    if (!res.ok) throw new Error(`Discord rejected the reminder: ${res.status} ${await res.text()}`);
  },
};
