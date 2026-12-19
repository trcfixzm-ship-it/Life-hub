const express = require('express');
const db = require('../db');
const { validate } = require('../middleware/validate');

// Generic per-user CRUD router. Every query is scoped by user_id.
// `columns` are the writable columns (schemas decide which the client may send).
function crudRouter({ table, createSchema, updateSchema, columns, order = 'id DESC', filters, beforeCreate, beforeUpdate, serialize = (r) => r }) {
  const router = express.Router();
  const out = (row) => { const { user_id, ...rest } = row; return serialize(rest); };
  const find = (id, userId) => db.prepare(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`).get(id, userId);
  const bind = (data) => { for (const k of Object.keys(data)) if (typeof data[k] === 'boolean') data[k] = data[k] ? 1 : 0; return data; };
  const parseId = (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) { res.status(400).json({ error: 'Invalid id' }); return null; }
    return id;
  };

  router.get('/', (req, res) => {
    const where = ['user_id = ?'];
    const params = [req.user.id];
    if (filters) {
      const f = filters(req.query);
      if (f.error) return res.status(400).json({ error: f.error });
      where.push(...f.where);
      params.push(...f.params);
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 1000);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const rows = db.prepare(`SELECT * FROM ${table} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset);
    res.json({ items: rows.map(out) });
  });

  router.post('/', validate(createSchema), (req, res) => {
    const data = { ...req.body };
    if (beforeCreate) beforeCreate(data, req);
    bind(data);
    const keys = columns.filter((c) => data[c] !== undefined);
    const info = db
      .prepare(`INSERT INTO ${table} (user_id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`)
      .run(req.user.id, ...keys.map((k) => data[k]));
    res.status(201).json(out(find(info.lastInsertRowid, req.user.id)));
  });

  router.get('/:id', (req, res) => {
    const id = parseId(req, res); if (!id) return;
    const row = find(id, req.user.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(out(row));
  });

  router.patch('/:id', validate(updateSchema), (req, res) => {
    const id = parseId(req, res); if (!id) return;
    const existing = find(id, req.user.id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const data = { ...req.body };
    if (beforeUpdate) beforeUpdate(data, existing, req);
    bind(data);
    const keys = columns.filter((c) => data[c] !== undefined);
    if (!keys.length) return res.status(400).json({ error: 'No fields to update' });
    db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ? AND user_id = ?`)
      .run(...keys.map((k) => data[k]), id, req.user.id);
    res.json(out(find(id, req.user.id)));
  });

  router.delete('/:id', (req, res) => {
    const id = parseId(req, res); if (!id) return;
    const info = db.prepare(`DELETE FROM ${table} WHERE id = ? AND user_id = ?`).run(id, req.user.id);
    if (!info.changes) return res.status(404).json({ error: 'Not found' });
    res.status(204).end();
  });

  return router;
}

module.exports = { crudRouter };
