const express = require('express');
const db = require('../db');
const { crudRouter } = require('../lib/crud');
const { z, slug, dateStr, timeStr } = require('../lib/schemas');
const { validate } = require('../middleware/validate');
const { isValidDate } = require('../lib/dates');
const { userToday, getSettings } = require('../lib/settings');
const { limitStatuses } = require('../services/limits');

const limitSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: slug,
  max_minutes: z.number().int().min(1).max(1440),
  active: z.boolean().optional(),
});

// ---- /limits ----
const limits = express.Router();
// GET /limits/status?date=YYYY-MM-DD  -> OK / warning (80%) / exceeded for each limit
limits.get('/status', (req, res) => {
  const date = req.query.date ?? userToday(req.user.id);
  if (!isValidDate(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  res.json(limitStatuses(req.user.id, date));
});
limits.use(crudRouter({
  table: 'limits',
  createSchema: limitSchema,
  updateSchema: limitSchema.partial(),
  columns: ['name', 'category', 'max_minutes', 'active'],
  order: 'id',
  serialize: (r) => ({ ...r, active: !!r.active }),
}));

// ---- /usage ----
const usageSchema = z.object({
  category: slug,
  minutes: z.number().int().min(1).max(1440),
  date: dateStr.optional(),
});
const usage = express.Router();
// POST /usage { category, minutes, date? } -> logs usage and returns the updated status of matching limits
usage.post('/', validate(usageSchema), (req, res) => {
  const uid = req.user.id;
  const today = userToday(uid);
  const { category, minutes } = req.body;
  const date = req.body.date || today;
  if (date > today) return res.status(400).json({ error: 'Cannot log usage for a future date' });
  const info = db.prepare('INSERT INTO usage_log (user_id, category, minutes, date) VALUES (?, ?, ?, ?)').run(uid, category, minutes, date);
  res.status(201).json({ logged: { id: info.lastInsertRowid, category, minutes, date }, ...limitStatuses(uid, date, { category }) });
});
// GET /usage?date= -> totals per category
usage.get('/', (req, res) => {
  const date = req.query.date ?? userToday(req.user.id);
  if (!isValidDate(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  const totals = db.prepare('SELECT category, SUM(minutes) AS minutes FROM usage_log WHERE user_id = ? AND date = ? GROUP BY category ORDER BY minutes DESC').all(req.user.id, date);
  res.json({ date, totals });
});
usage.delete('/:id', (req, res) => {
  if (db.prepare("SELECT 1 FROM members WHERE user_id = ? AND role = 'child'").get(req.user.id)) return res.status(403).json({ error: 'Children cannot delete usage' });
  const info = db.prepare('DELETE FROM usage_log WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

// ---- /settings (time zone + quiet hours) ----
const settingsSchema = z.object({
  tz_offset_minutes: z.number().int().min(-720).max(840).optional(),
  quiet_start: timeStr.nullable().optional(),
  quiet_end: timeStr.nullable().optional(),
});
const settings = express.Router();
settings.get('/', (req, res) => res.json(getSettings(req.user.id)));
settings.put('/', validate(settingsSchema), (req, res) => {
  const next = { ...getSettings(req.user.id), ...req.body };
  if (!!next.quiet_start !== !!next.quiet_end) return res.status(400).json({ error: 'Set both quiet_start and quiet_end, or neither' });
  db.prepare(
    `INSERT INTO user_settings (user_id, tz_offset_minutes, quiet_start, quiet_end) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET tz_offset_minutes = excluded.tz_offset_minutes, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end`
  ).run(req.user.id, next.tz_offset_minutes, next.quiet_start ?? null, next.quiet_end ?? null);
  res.json(getSettings(req.user.id));
});

module.exports = { limitsRouter: limits, usageRouter: usage, settingsRouter: settings };
