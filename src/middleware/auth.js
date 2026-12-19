const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db');

// Reads "Authorization: Bearer <token>", sets req.user = { id }.
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header' });
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    // Reject tokens of deleted accounts.
    if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(payload.sub)) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    if ((payload.v || 0) !== (db.prepare('SELECT v FROM token_ver WHERE user_id = ?').get(payload.sub)?.v || 0)) return res.status(401).json({ error: 'Invalid or expired token' });
    req.user = { id: payload.sub };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = { requireAuth };
