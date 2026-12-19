const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const config = require('../config');
const { validate } = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// Brute-force protection on login/register: 20 attempts per 15 min per IP.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, try again later' },
});

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

function signToken(userId) {
  return jwt.sign({ sub: userId, v: db.prepare('SELECT v FROM token_ver WHERE user_id = ?').get(userId)?.v || 0 }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, created_at: u.created_at });

router.post('/register', authLimiter, validate(registerSchema), (req, res) => {
  const { email, name, password } = req.body;

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: 'Email already registered' });

  const hash = bcrypt.hashSync(password, 12);
  const info = db
    .prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
    .run(email, name, hash);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ user: publicUser(user), token: signToken(user.id) });
});

router.post('/login', authLimiter, validate(loginSchema), (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  // Same error for unknown email and wrong password so attackers can't probe for accounts.
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({ user: publicUser(user), token: signToken(user.id) });
});

// Handy for clients to check a token and for testing per-user data access.
router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(401).json({ error: 'User no longer exists' });
  res.json({ user: publicUser(user) });
});

// DELETE /auth/me { password } -> permanently deletes the account and ALL its data
router.delete('/me', requireAuth, validate(z.object({ password: z.string().min(1) })), (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user || !bcrypt.compareSync(req.body.password, user.password_hash)) {
    return res.status(401).json({ error: 'Incorrect password' });
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id); // cascades to every table
  res.status(204).end();
});

module.exports = router;
