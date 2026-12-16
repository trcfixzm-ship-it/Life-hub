const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('../lib/schemas');
const { validate } = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const asyncH = require('../middleware/async');
const { MODULES, NAMES, selectRows, importRows } = require('../lib/modules');
const { toCsv, parseCsv } = require('../lib/csv');
const { userToday } = require('../lib/settings');
const sheets = require('../services/sheets');

const router = express.Router();
const MAX_ROWS = 5000;

// GET /export/tasks.csv  (also: notes, expenses, habits, habit_checkins, balance, limits, usage, budgets)
router.get('/export/:module.csv', requireAuth, (req, res) => {
  const name = req.params.module;
  if (!MODULES[name]) return res.status(404).json({ error: `Unknown module. Use one of: ${NAMES.join(', ')}` });
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` });
  res.send(toCsv(MODULES[name].cols, selectRows(req.user.id, name)));
});

// POST /import/tasks   Content-Type: text/csv   (body = CSV with a header row; see export for columns)
router.post('/import/:module', requireAuth, express.text({ type: ['text/csv', 'text/plain', 'application/csv'], limit: '2mb' }), (req, res) => {
  const name = req.params.module;
  if (!MODULES[name]) return res.status(404).json({ error: `Unknown module. Use one of: ${NAMES.join(', ')}` });
  if (typeof req.body !== 'string' || !req.body.trim()) return res.status(400).json({ error: 'Send the CSV as the request body with Content-Type: text/csv' });
  const { header, rows } = parseCsv(req.body);
  if (!header.some((c) => MODULES[name].cols.includes(c))) return res.status(400).json({ error: `No recognised columns. Expected: ${MODULES[name].cols.join(', ')}` });
  if (rows.length > MAX_ROWS) return res.status(413).json({ error: `Too many rows (max ${MAX_ROWS})` });
  const result = importRows(req.user.id, name, rows, { today: userToday(req.user.id) });
  res.status(result.errors.length && !result.created && !result.updated ? 400 : 200).json({ ...result, errors: result.errors.slice(0, 50) });
});

// ---- Google Sheets ----
const syncLimiter = rateLimit({
  windowMs: 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 1000 : 6,
  keyGenerator: (req) => `user-${req.user.id}`,
  message: { error: 'Sync is rate limited, try again in a minute' },
});
const connectSchema = z.object({
  spreadsheet_id: z.string().trim().min(10).max(300).transform((s) => (s.match(/spreadsheets\/d\/([A-Za-z0-9_-]+)/) || [null, s])[1]).refine((s) => /^[A-Za-z0-9_-]{10,100}$/.test(s), 'Not a valid spreadsheet ID or URL'),
});
const syncSchema = z.object({
  direction: z.enum(['both', 'push']).optional(),
  modules: z.array(z.enum(NAMES)).max(NAMES.length).optional(),
});

router.get('/integrations/sheets/status', requireAuth, (req, res) => res.json(sheets.status(req.user.id)));
router.post('/integrations/sheets/connect', requireAuth, validate(connectSchema), asyncH(async (req, res) => res.json(await sheets.connect(req.user.id, req.body.spreadsheet_id))));
router.post('/integrations/sheets/sync', requireAuth, syncLimiter, validate(syncSchema), asyncH(async (req, res) => res.json(await sheets.sync(req.user.id, req.body))));
router.delete('/integrations/sheets', requireAuth, (req, res) => { sheets.disconnect(req.user.id); res.status(204).end(); });

module.exports = router;
