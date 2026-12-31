# Live shuttle buses

The government vehicle service does not answer Cloudflare and does not allow other websites to read it,
so a computer that can open it runs `sender/` and posts positions once a minute.

- `GET /api/buses`: positions that visitors see. Only the shuttle area, only the last 15 minutes.
- `POST /api/buses`: from the sender, with `Authorization: Bearer <SENDER_KEY>`.
- Everything stops at `ENDS_AT`.

Vehicle numbers and the key live only in `sender/bus-settings.json` on that computer. Never commit that file.

Tests: `npx wrangler` must be available, then `node --test test/buses.test.mjs`.

To turn it off: remove the route `puduvairaksha.in/api/buses`, or delete the Worker `puduvairaksha-buses`. The Shuttles page then looks as it did before.
