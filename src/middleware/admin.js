const db = require('../db');

// Must run after requireAuth. The email comes from the database, never from the request.
function requireAdmin(req, res, next) {
  const admin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const user = db.prepare('SELECT email FROM users WHERE id = ?').get(req.user.id);
  if (!admin || user?.email.toLowerCase() !== admin) return res.status(403).json({ error: 'Admin only' });
  next();
}

module.exports = { requireAdmin };
