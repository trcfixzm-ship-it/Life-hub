# Personal Life API

One API to manage daily life: tasks, notes, money, habits, life balance and healthy screen time,
with private accounts, CSV/Google Sheets connection, a web dashboard and a Chrome extension.

Built in phases: 1 Foundation, 2 Life Balance, 3 Personal Limits, 4 Habits/Tasks/Expenses,
5 Spreadsheet, 6 Insights, 7 Clients (dashboard + Chrome extension), 8 Polish (security, tests, docs, deployment).

## Run it
```bash
npm install
cp .env.example .env     # set JWT_SECRET (the file shows how to generate one)
npm run dev              # API + dashboard at http://localhost:3000
npm test
```
Open http://localhost:3000, create an account and use the dashboard. API reference: `docs/API.md`.

## Chrome extension (screen limits)
1. Run the API somewhere reachable (localhost is fine for testing).
2. Chrome > `chrome://extensions` > Developer mode > Load unpacked > pick the `extension/` folder.
3. In its options page enter the API address, sign in, choose notify / delay / block and edit the site categories.
4. In the dashboard (Limits tab) create a limit whose category name matches, e.g. `social_media` max 45.

Every minute of active time on a listed site is sent to `POST /usage`. At 80% you get a notification;
when exceeded (or during quiet hours) it delays or blocks, as you chose. The extension is a nudge, not
a lock: you can disable it in Chrome. Add an `icon.png` to `extension/` if you want a notification icon.

## Spreadsheets
- **CSV / Excel:** `GET /export/tasks.csv`, `POST /import/tasks` (see `docs/API.md`).
- **Google Sheets, two-way (server side):** create a Google Cloud project, enable the *Google Sheets API* and
  *Google Drive API*, create a service account + JSON key, set `GOOGLE_SERVICE_ACCOUNT_JSON` (or
  `GOOGLE_APPLICATION_CREDENTIALS`), share your spreadsheet with the service account's email as Editor, then
  `POST /integrations/sheets/connect` and `POST /integrations/sheets/sync`. Last edit wins. Delete rows in the app, not the sheet.
- **Live formulas (Apps Script):** paste `apps-script/Code.gs` into the sheet (Extensions > Apps Script) and use the "Life API" menu.

## Security notes
bcrypt password hashing, JWT auth, zod input validation, helmet headers, rate limiting (global + login/register + sync),
every query scoped to the signed-in user, secrets only in environment variables, spreadsheet formula-injection protection,
account deletion. Sheet IDs are treated as secrets; with one shared service account a multi-user product should move to per-user Google OAuth.
The dashboard keeps the token in `localStorage` (simple, but readable by any XSS bug; all dashboard output is inserted as text, never HTML).

## Deploy
`docker build -t life-api . && docker run -p 3000:3000 -v life-data:/data -e JWT_SECRET=... life-api`
(or any Node host: set `JWT_SECRET`, `TRUST_PROXY=1`, and keep `DB_PATH` on persistent storage). Put it behind HTTPS.
SQLite is fine for personal use and small groups. Moving to PostgreSQL later means porting the queries in `src/routes` and `src/services`.

## Not built
The Android app (the API is ready for it: it would send usage with `POST /usage` like the extension does).
