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
