const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('./db');
const { requireAuth: auth } = require('./middleware/auth');
const wrap = (f) => (req, res, next) => f(req, res).catch(next);
const env = process.env;
const DAY = 86400000;
const PLANS = { personal: Number(env.PRICE_PERSONAL) || 50, family: Number(env.PRICE_FAMILY) || 120 };
const appUrl = () => (env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const fail = (res, code, error) => res.status(code).json({ error });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

const sub = (id) => db.prepare('SELECT * FROM subs WHERE user_id = ?').get(id);
const member = (id) => db.prepare('SELECT m.*, f.owner_id, f.code FROM members m JOIN families f ON f.id = m.family_id WHERE m.user_id = ?').get(id);
function own(id) {
  const s = sub(id);
  if (s && s.until > Date.now()) return s.plan;
  const u = db.prepare('SELECT created_at FROM users WHERE id = ?').get(id);
  if (s?.plan === 'revoked') return null;
  return Date.parse(u.created_at.replace(' ', 'T') + 'Z') + 7 * DAY > Date.now() ? 'trial' : null;
}
const familyOk = (id) => ['family', 'trial'].includes(own(id));
const billing = () => env.BILLING_ENABLED === '1';
function paid(req, res, next) {
  const m = member(req.user.id);
  if (!billing() || own(req.user.id) || (m && familyOk(m.owner_id))) return next();
  fail(res, 402, 'Subscription required');
}

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60000, limit: env.NODE_ENV === 'test' ? 1000 : 10 });

async function call(url, key, body) {
  if (!key) throw Object.assign(new Error('Service not configured'), { status: 501 });
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Provider error ${r.status}`);
  return r.json();
}

router.get('/billing', auth, (req, res) => res.json({ enabled: billing(), plan: own(req.user.id), until: sub(req.user.id)?.until || null, prices: PLANS }));
// Public: the number customers message to pay. Digits only, with country code.
router.get('/contact', (req, res) => res.json({ whatsapp: (env.WHATSAPP_NUMBER || '').replace(/\D/g, '') }));

router.post('/password/forgot', limiter, wrap(async (req, res) => {
  const email = String(req.body.email || '').trim();
  const u = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (u) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT OR REPLACE INTO resets (user_id, hash, expires) VALUES (?, ?, ?)').run(u.id, sha(token), Date.now() + 30 * 60000);
    // Not awaited: response time must not reveal whether the account exists.
    call('https://api.resend.com/emails', env.RESEND_API_KEY, { from: env.MAIL_FROM, to: email, subject: 'Reset your password', text: `Link valid for 30 minutes: ${appUrl()}/reset.html#${token}` })
      .catch((e) => console.error('Reset email failed:', e.message));
  }
  res.json({ message: 'If that account exists, a link has been sent' });
}));
router.post('/password/reset', limiter, (req, res) => {
  const { token, password } = req.body;
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) return fail(res, 400, 'Password must be 8 to 128 characters');
  const r = db.prepare('SELECT * FROM resets WHERE hash = ? AND expires > ?').get(sha(String(token)), Date.now());
  if (!r) return fail(res, 400, 'Link is invalid or expired');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), r.user_id);
  db.prepare('INSERT INTO token_ver (user_id, v) VALUES (?, 1) ON CONFLICT(user_id) DO UPDATE SET v = v + 1').run(r.user_id);
  db.prepare('DELETE FROM resets WHERE user_id = ?').run(r.user_id);
  res.json({ message: 'Password changed' });
});

router.post('/family', auth, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80) || 'My family';
  if (member(req.user.id)) return fail(res, 409, 'Already in a family');
  if (billing() && !familyOk(req.user.id)) return fail(res, 402, 'Family plan required');
  const code = crypto.randomBytes(6).toString('hex');
  const id = db.prepare('INSERT INTO families (name, owner_id, code) VALUES (?, ?, ?)').run(name, req.user.id, code).lastInsertRowid;
  db.prepare("INSERT INTO members (user_id, family_id, role) VALUES (?, ?, 'admin')").run(req.user.id, id);
  res.status(201).json({ code });
});
router.post('/family/join', auth, limiter, (req, res) => {
  const f = db.prepare('SELECT id FROM families WHERE code = ?').get(String(req.body.code || '').trim());
  if (!f) return fail(res, 404, 'Invalid code');
  if (member(req.user.id)) return fail(res, 409, 'Already in a family');
  db.prepare("INSERT INTO members (user_id, family_id, role) VALUES (?, ?, 'child')").run(req.user.id, f.id);
  res.status(201).json({ role: 'child' });
});
const admin = (req, res, next) => {
  const m = member(req.user.id);
  if (m?.role !== 'admin') return fail(res, 403, 'Admin only');
  req.family = m;
  const id = Number(req.params.id);
  if (req.params.id && !db.prepare("SELECT 1 FROM members WHERE user_id = ? AND family_id = ? AND role != 'admin'").get(id, m.family_id)) return fail(res, 404, 'Not found');
  next();
};
router.get('/family', auth, (req, res) => {
  const m = member(req.user.id);
  if (!m) return res.json({ role: null });
  if (m.role !== 'admin') return res.json({ role: m.role });
  const { userToday } = require('./lib/settings');
  const members = db.prepare('SELECT u.id, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.family_id = ? AND m.user_id != ?').all(m.family_id, req.user.id)
    .map((c) => c.role !== 'child' ? c : {
      ...c,
      usage: db.prepare('SELECT category, SUM(minutes) AS minutes FROM usage_log WHERE user_id = ? AND date = ? GROUP BY category').all(c.id, userToday(c.id)),
      rules: db.prepare('SELECT category, max_minutes FROM family_rules WHERE user_id = ?').all(c.id),
    });
  res.json({ role: 'admin', code: m.code, members });
});
router.put('/family/members/:id/role', auth, admin, (req, res) => {
  if (!['parent', 'child'].includes(req.body.role)) return fail(res, 400, 'Role must be parent or child');
  db.prepare('UPDATE members SET role = ? WHERE user_id = ?').run(req.body.role, Number(req.params.id));
  res.json({ ok: true });
});
router.put('/family/members/:id/rules', auth, admin, (req, res) => {
  const { category, max_minutes: max } = req.body;
  if (typeof category !== 'string' || !/^[a-z0-9_]{1,40}$/.test(category) || !Number.isInteger(max) || max < 0 || max > 1440) return fail(res, 400, 'Invalid rule');
  db.prepare('INSERT OR REPLACE INTO family_rules (user_id, category, max_minutes) VALUES (?, ?, ?)').run(Number(req.params.id), category, max);
  res.json({ ok: true });
});
module.exports = { router, paid };
