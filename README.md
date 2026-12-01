# linear-discord-relay

A Cloudflare Worker that posts Linear activity to a Discord channel: new issues, status changes, assignee changes and new comments. Other edits are ignored.

Linear's own Discord integration can't do this. It only creates and searches issues and posts a daily summary.

## Setup

1. In Discord, open Edit Channel > Integrations > Webhooks > New Webhook and copy the URL.
2. Deploy:
   ```sh
   npm install
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put DISCORD_WEBHOOK_URL
   ```
3. In Linear, go to Settings > API > Webhooks > New webhook (admin only). Use the `workers.dev` URL from step 2, pick your team, and tick Issues and Comments. Then add the signing secret shown on the webhook's page:
   ```sh
   npx wrangler secret put LINEAR_WEBHOOK_SECRET
   ```

## Behavior

- Requests without a valid `Linear-Signature`, or older than a minute, are rejected.
- The Worker replies to Linear first and posts to Discord afterwards, so a slow Discord never causes retries.
- Discord errors appear in `npx wrangler tail`.
- Comments are cut at 600 characters, and mentions in them don't ping anyone.

## Development

```sh
npm test
```

## License

MIT
