const express = require('express');
const db = require('../db');
const { z, dateStr } = require('../lib/schemas');
const { validate } = require('../middleware/validate');
const { AREAS } = require('../lib/scores');
const { weekStart, RANGE_DAYS } = require('../lib/dates');
const { userToday } = require('../lib/settings');
const { buildReport } = require('../services/balance');

const scoreField = z.number().int().min(1).max(10).optional();
const checkinSchema = z.object({
  scores: z.object(Object.fromEntries(AREAS.map((a) => [a, scoreField]))).strict()
    .refine((o) => Object.values(o).some((v) => v !== undefined), 'Provide at least one score'),
  week_start: dateStr.optional(),
  note: z.string().max(1000).optional(),
});
const goalSchema = z.object({
  area: z.enum(AREAS),
  target_score: z.number().int().min(1).max(10),
  description: z.string().max(300).nullish(),
});

const router = express.Router();

function weekScores(userId, week) {
  const rows = db.prepare('SELECT area, score FROM balance_scores WHERE user_id = ? AND week_start = ?').all(userId, week);
  return Object.fromEntries(rows.map((r) => [r.area, r.score]));
}

// POST /balance/checkin { scores: { health: 7, rest: 4, ... }, week_start?, note? }
router.post('/checkin', validate(checkinSchema), (req, res) => {
  const uid = req.user.id;
  const week = weekStart(req.body.week_start || userToday(uid));
  const upsert = db.prepare(
    `INSERT INTO balance_scores (user_id, week_start, area, score, note) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, week_start, area) DO UPDATE SET score = excluded.score, note = COALESCE(excluded.note, note)`
  );
  db.transaction(() => {
    for (const [area, score] of Object.entries(req.body.scores)) {
      if (score !== undefined) upsert.run(uid, week, area, score, req.body.note ?? null);
    }
  })();
  res.status(201).json({ week_start: week, scores: weekScores(uid, week) });
});

// GET /balance/checkins?limit=12  -> recent weeks
router.get('/checkins', (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 104);
  const weeks = db.prepare('SELECT DISTINCT week_start FROM balance_scores WHERE user_id = ? ORDER BY week_start DESC LIMIT ?').all(req.user.id, limit);
  res.json({ items: weeks.map((w) => ({ week_start: w.week_start, scores: weekScores(req.user.id, w.week_start) })) });
});

// GET /balance/report?range=week|month|quarter
router.get('/report', (req, res) => {
  const range = req.query.range || 'month';
  if (!RANGE_DAYS[range]) return res.status(400).json({ error: 'range must be week, month or quarter' });
  res.json(buildReport(req.user.id, range));
});

const goals = express.Router();
goals.get('/', (req, res) => {
  res.json({ items: db.prepare('SELECT area, target_score, description FROM goals WHERE user_id = ? ORDER BY area').all(req.user.id) });
});
// POST /goals { area, target_score, description? }  (one goal per area; posting again updates it)
goals.post('/', validate(goalSchema), (req, res) => {
  const { area, target_score, description } = req.body;
  db.prepare(
    `INSERT INTO goals (user_id, area, target_score, description) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, area) DO UPDATE SET target_score = excluded.target_score, description = excluded.description`
  ).run(req.user.id, area, target_score, description ?? null);
  res.status(201).json({ area, target_score, description: description ?? null });
});
goals.delete('/:area', (req, res) => {
  const info = db.prepare('DELETE FROM goals WHERE user_id = ? AND area = ?').run(req.user.id, req.params.area);
  if (!info.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = { balanceRouter: router, goalsRouter: goals };
