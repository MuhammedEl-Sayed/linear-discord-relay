# linear-discord-relay

A Cloudflare Worker that posts Linear activity to a Discord channel:

- Issues: new issues, status changes and assignee changes
- Comments: new comments
- Documents: new docs and renames (content edits are skipped, since every autosave sends one)
- Projects: new projects, status changes and lead changes
- Project and initiative updates: new updates with their health
- Initiatives: new initiatives and status changes

Other edits are ignored.

## Setup

1. In Discord, open Edit Channel > Integrations > Webhooks > New Webhook and copy the URL.
2. Deploy:
   ```sh
   npm install
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put DISCORD_WEBHOOK_URL
   ```
3. In Linear, go to Settings > API > Webhooks > New webhook (admin only). Use the `workers.dev` URL from step 2, pick your team, and tick Issues, Comments, Documents, Projects, Project updates, Initiatives and Initiative updates. If doc, project or initiative posts never show up, switch the webhook to "All public teams". Then add the signing secret shown on the webhook's page:
   ```sh
   npx wrangler secret put LINEAR_WEBHOOK_SECRET
   ```

## Ticket links in chat (optional)

A bot in the same Worker replies with a link, status and assignee when someone types a ticket ID like `LON-12` in Discord. It only matches the team keys in `LINEAR_TEAM_KEYS` in `wrangler.toml`, and skips IDs inside code and URLs.

1. In the [Discord developer portal](https://discord.com/developers/applications), create an application, open Bot, reset the token and copy it. Turn on **Message Content Intent** on the same page.
2. Under OAuth2 > URL Generator, tick only the `bot` scope. In the Bot Permissions panel that appears, tick View Channels, Send Messages, Embed Links and Read Message History. Open the generated URL to add the bot to your server.
3. In Linear, create a personal API key (Settings > Account > Security & access). Read access is enough.
4. Add both secrets and deploy:
   ```sh
   npx wrangler secret put DISCORD_BOT_TOKEN
   npx wrangler secret put LINEAR_API_KEY
   npm run deploy
   ```

The bot connects within a minute. A Durable Object holds the connection, and a once-a-minute cron reopens it after deploys or drops. Without both secrets, the bot stays off.

The connection stays open all the time, which uses most of the free plan's daily Durable Object allowance. The $5 paid plan covers it easily.

## Meeting reminder (optional)

`meeting-reminder/` is a separate Worker that pings a Discord role an hour before a weekly meeting. The role is `DISCORD_ROLE_ID` in its `wrangler.toml`, the schedule is next to it, and the meeting time in the message is in `index.js`.

```sh
npx wrangler deploy -c meeting-reminder/wrangler.toml
npx wrangler secret put DISCORD_WEBHOOK -c meeting-reminder/wrangler.toml
```

## Secrets

| Secret | What it is | Where to get it |
| --- | --- | --- |
| `DISCORD_WEBHOOK_URL` | Where the relay posts Linear activity | Discord channel settings > Integrations > Webhooks > Copy Webhook URL |
| `LINEAR_WEBHOOK_SECRET` | Proves incoming events came from Linear. It can't read anything from Linear. | The signing secret on the Linear webhook's page |
| `DISCORD_BOT_TOKEN` | Lets the ticket-link bot read and reply in chat | Discord developer portal > your app > Bot > Reset Token (shown once) |
| `LINEAR_API_KEY` | Lets the bot look up a ticket's title, status and assignee | Linear Settings > Account > Security & access > Personal API keys (read access) |

`npx wrangler secret list` shows which ones are set.

## Behavior

- Requests without a valid `Linear-Signature`, or older than a minute, are rejected.
- The Worker replies to Linear first and posts to Discord afterwards, so a slow Discord never causes retries.
- Discord errors appear in `npx wrangler tail`.
- Comments and updates are cut at 600 characters and doc previews at 300. Mentions never ping anyone.

## Development

```sh
npm test
```

## License

MIT
