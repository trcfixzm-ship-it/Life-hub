const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/admin');

const DAY = 86400000;
const router = express.Router();
router.use(rateLimit({ windowMs: 60000, limit: process.env.NODE_ENV === 'test' ? 10000 : 60 }), requireAuth, requireAdmin);

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
function users() {
  const now = Date.now();
  return db.prepare('SELECT u.id, u.name, u.email, u.created_at, s.plan, s.until FROM users u LEFT JOIN subs s ON s.user_id = u.id ORDER BY u.id DESC')
    .all().map(({ until, ...u }) => {
      const trial = Date.parse(u.created_at.replace(' ', 'T') + 'Z') + 7 * DAY > now;
      const status = until > now && u.plan !== 'revoked' ? 'paid' : trial && u.plan !== 'revoked' ? 'trial' : 'expired';
      return { ...u, paid_until: iso(until), status };
    });
}
const exists = (id) => db.prepare('SELECT 1 FROM users WHERE id = ?').get(id);

router.get('/users', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const f = String(req.query.filter || '');
  res.json(users().filter((u) => (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) && (!f || u.status === f || u.plan === f)));
});

const approval = z.object({
  plan: z.enum(['personal', 'family']),
  days: z.number().int().min(1).max(366).default(30),
  amount: z.number().min(0).max(1000000),
  method: z.string().trim().min(1).max(40),
  note: z.string().trim().max(500).default(''),
});
router.post('/users/:id/approve', (req, res) => {
  const p = approval.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', ') });
  const id = Number(req.params.id);
  if (!exists(id)) return res.status(404).json({ error: 'User not found' });
  const { plan, days, amount, method, note } = p.data;
  const until = db.transaction(() => {
    const old = db.prepare('SELECT until FROM subs WHERE user_id = ?').get(id)?.until || 0;
    const next = Math.max(Date.now(), old) + days * DAY;
    db.prepare('INSERT OR REPLACE INTO subs (user_id, plan, until) VALUES (?, ?, ?)').run(id, plan, next);
    db.prepare("INSERT INTO payments (tx_ref, user_id, plan, amount, used, method, note, days, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, datetime('now'))")
      .run(`manual-${crypto.randomUUID()}`, id, plan, amount, method, note, days);
    return next;
  })();
  res.json({ paid_until: iso(until) });
});

router.post('/users/:id/revoke', (req, res) => {
  const id = Number(req.params.id);
  if (!exists(id)) return res.status(404).json({ error: 'User not found' });
  const now = Date.now();
  // plan 'revoked' also ends any remaining free trial.
  db.prepare("INSERT OR REPLACE INTO subs (user_id, plan, until) VALUES (?, 'revoked', ?)").run(id, now);
  res.json({ paid_until: iso(now) });
});

router.get('/payments', (req, res) => {
  res.json(db.prepare('SELECT p.tx_ref AS ref, p.user_id, u.email, p.plan, p.amount, p.days, p.method, p.note, p.created_at FROM payments p JOIN users u ON u.id = p.user_id WHERE p.used = 1 ORDER BY p.created_at DESC, p.rowid DESC LIMIT 500').all());
});

router.get('/stats', (req, res) => {
  const all = users();
  const paid = all.filter((u) => u.status === 'paid');
  res.json({
    active_paid: paid.length,
    trials: all.filter((u) => u.status === 'trial').length,
    expiring_7_days: paid.filter((u) => Date.parse(u.paid_until) <= Date.now() + 7 * DAY).length,
    month_amount: db.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE used = 1 AND created_at >= datetime('now', 'start of month')").get().total,
  });
});

module.exports = router;
