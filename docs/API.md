# API reference

All endpoints except `/health`, `/auth/register` and `/auth/login` need `Authorization: Bearer <token>`.
Errors look like `{ "error": "..." }`; validation errors add `details: [{ field, message }]`.
Dates are `YYYY-MM-DD`. "Today" uses the time zone offset saved in `/settings` (default UTC).

## Auth
| | |
|---|---|
| `POST /auth/register` | `{ email, name, password(min 8) }` -> `{ user, token }` |
| `POST /auth/login` | `{ email, password }` -> `{ user, token }` |
| `GET /auth/me` | current user |
| `DELETE /auth/me` | `{ password }` -> permanently deletes the account and all data |

## Tasks `/tasks`, Notes `/notes`
Standard CRUD: `GET /` (list), `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id`.
- Task: `{ title, notes?, due_date?, remind_at?(ISO), done? }`. Filters: `?done=true|false&due_before=&due_after=&limit=&offset=`.
- Note: `{ title, body? }`. Search: `?q=text`.

## Expenses `/expenses`, Budgets `/budgets`
- `POST /expenses` `{ amount, category, note?, spent_on? }` (CRUD like tasks). Filters: `?month=YYYY-MM&from=&to=&category=`.
- `GET /expenses/summary?month=YYYY-MM` -> total, previous month, daily average, per-category totals vs budget (`ok|warning|over`).
- `GET /budgets`, `PUT /budgets { category, monthly_limit }`, `DELETE /budgets/:category`.

## Habits `/habits`
- `GET /habits` -> habits with `done_today`, `current_streak`, `longest_streak`, `last_7_days`. `?archived=true` for archived.
- `POST /habits { name }`, `PATCH /habits/:id { name?, archived? }`, `DELETE /habits/:id`.
- `POST /habits/:id/checkin { date? }` (today by default, past days allowed), `DELETE /habits/:id/checkin/:date`.

## Life balance
Areas: health, family, friends, career, money, faith, learning, fun, rest.
- `POST /balance/checkin { scores: { health: 7, rest: 4 }, week_start?, note? }` (1-10; posting again for the same week updates it)
- `GET /balance/checkins?limit=12` -> recent weeks.
- `GET /balance/report?range=week|month|quarter` -> per area: your scores (average, latest, trend), the **auto score from your data**, and a combined score; plus `weakest` areas and goal gaps.
  Auto scores: Health <- habit completion, Career <- finished tasks, Money <- budgets respected, Rest <- exceeded screen limits.
- `POST /goals { area, target_score, description? }`, `GET /goals`, `DELETE /goals/:area`.

## Personal limits (screen time)
- `POST /limits { name, category, max_minutes }` (category like `social_media`), plus `GET/PATCH/DELETE /limits/:id`.
- `POST /usage { category, minutes, date? }` -> logs usage and returns the updated status of matching limits.
- `GET /limits/status?date=` -> for each limit: `used_minutes`, `remaining_minutes`, `percent`, `status` (`ok` | `warning` at 80% | `exceeded`), `action` (`none` | `notify` | `delay_or_block`), `reason` (`limit` | `quiet_hours`), `streak_days`; plus `quiet_hours`.
- `GET /usage?date=` totals per category, `DELETE /usage/:id`.
- `GET/PUT /settings { tz_offset_minutes?, quiet_start?, quiet_end? }` ("HH:MM", overnight windows work, e.g. 22:00-06:00).
The API tracks and decides; clients (extension/app) notify, delay or block.

## Insights
- `GET /insights/weekly` -> last-7-day stats and rule-based tips.
- `GET /insights/coach` -> AI tips when `ANTHROPIC_API_KEY` is set (only aggregated numbers are sent), otherwise the rule-based tips. `source` says which.

## Spreadsheets
- `GET /export/{module}.csv` and `POST /import/{module}` (body = CSV, `Content-Type: text/csv`).
  Modules: tasks, notes, expenses, habits, habit_checkins, balance, limits, usage, budgets.
  Import updates rows whose `id` is yours and inserts the rest; bad rows are reported by row number and don't block good ones. Exports neutralise `=`/`+`/`@` cells so they can't run as formulas. Excel opens the CSVs directly.
- Google Sheets (server-side, two-way): `POST /integrations/sheets/connect { spreadsheet_id | url }`, `GET /integrations/sheets/status`, `POST /integrations/sheets/sync { direction?: "both"|"push", modules? }`, `DELETE /integrations/sheets`.
  See the README for the one-time Google setup. Conflict rule: last edit wins (details in `src/services/sheets.js`).
- Apps Script (live formulas, read-only view): `apps-script/Code.gs`.
