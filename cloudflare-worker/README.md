# puduvairaksha-api: live parking data

The website reads parking from this Worker, and the Worker reads and writes the D1 database `puduvairaksha-db` (binding `DB`).
An administrator's save is one database transaction. The next read by any visitor returns it. No commit or deployment is involved.

This folder is deployed on its own. Merging to `main` deploys only the website, and `.assetsignore` keeps this folder off the public site.

## Endpoints

Every answer is JSON with `ok`. Errors add `code` and `error`. All answers are `Cache-Control: no-store`, except photos.

| Method and path | Purpose | Who |
|---|---|---|
| GET `/api/health` | Worker and database status | Public |
| GET `/api/parking` | Visible lots, two-wheeler streets, missing person alerts, last update time | Public |
| GET `/api/parking/:id` | One visible lot | Public |
| GET `/api/photos/:id` | An uploaded photo | Public |
| GET `/api/photos/missing-:id` | Photo of a missing person, only while the alert is shown. Never cached | Public |
| POST `/api/admin/login`, `/api/admin/logout` | Start and end a session | Admins |
| GET `/api/admin/session` | Who is signed in (401 when nobody) | Admins |
| GET `/api/admin/parking` | All lots, including disabled, with `version` | Parking permission |
| POST `/api/admin/parking` | Add a lot | Parking permission |
| PUT `/api/admin/parking/:id` | Edit a lot. Send the `version` you loaded. Fields you leave out are kept | Parking permission |
| DELETE `/api/admin/parking/:id?version=N` | Delete a lot | Primary Administrator |
| PUT `/api/admin/two-wheeler-streets` | Replace the street list | Parking permission |
| GET, POST `/api/admin/missing`, PUT, DELETE `/api/admin/missing/:id` | Missing person alerts. Deleting one removes its details and photo | Announcements permission |
| GET `/api/admin/audit` | Change history (own entries only, except the Primary Administrator) | Admins |
| GET, POST `/api/admin/users`, PUT `/api/admin/users/:username` | Accounts in the Users & Access tab | Primary Administrator |

Status codes: 400 malformed, 401 not signed in, 403 not permitted or wrong website, 404 missing, 409 duplicate or changed by someone else, 422 invalid value, 429 too many sign-in attempts, 503 not configured or database down.

## Accounts and security

- The Primary (Super) Administrator signs in as `superadmin` with the `ADMIN_PASSWORD` secret. The username is the `SUPER_ADMIN_USERNAME` variable.
- Other admins are created in the Users & Access tab and stored in D1. "Traffic & Parking Officer" can manage parking.
- Sessions last 8 hours, in a `Secure`, `HttpOnly`, `SameSite=Strict` cookie. D1 holds only a keyed hash of the session.
- Changes are accepted only from the addresses in `ADMIN_ORIGINS`. Ten failed sign-ins in 15 minutes block that network address.
- Changing `ADMIN_PASSWORD` signs the Primary Administrator out everywhere.
- Changing `SESSION_SECRET` signs everyone out **and** makes the other admins' passcodes stop working. Reset them in Users & Access afterwards.

## First release, in this order

1. Set the secrets `ADMIN_PASSWORD` and `SESSION_SECRET` (a long random value) on the Worker, in the Cloudflare dashboard or with `npx wrangler secret put NAME`.
2. `npm install`, then `npx wrangler d1 migrations apply puduvairaksha-db --remote`.
3. `npx wrangler deploy`. This also adds the route `puduvairaksha.in/api/*`. It changes no DNS record.
4. Open `https://puduvairaksha.in/api/health` and `/api/parking`: expect `"database":"connected"` and 10 lots.
5. Merge the website pull request.

To undo: roll back each Worker under Deployments in Cloudflare, and remove the `/api/*` route. D1 Time Travel can restore earlier data.

## Development

`npm test` starts the real Worker on an empty local D1 and checks migration, permissions, validation, conflicts and sessions. It never touches Cloudflare.
`npm run seed` rebuilds the seed migration from `data/bootstrap.json`. Do not do this after the first release.
