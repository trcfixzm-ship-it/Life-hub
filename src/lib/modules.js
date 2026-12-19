// Registry of the data modules that can be exported / imported / synced to a spreadsheet.
const { z } = require('zod');
const db = require('../db');
const { isValidDate, nowSql } = require('./dates');
const { AREAS } = require('./scores');
const { unsanitizeCell } = require('./csv');

// Spreadsheet cells arrive as text; blank means "not provided".
const blankToUndef = (inner) => z.preprocess((v) => (v === null || v === '' ? undefined : v), inner);
const num = (inner) => blankToUndef(inner);
const bool = z.preprocess((v) => {
  if (v === null || v === undefined || v === '') return undefined;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  return v;
}, z.boolean().optional());
const date = z.string().refine(isValidDate, 'Must be YYYY-MM-DD');
const text = (max) => z.string().max(max).nullish();
const idField = num(z.coerce.number().int().positive().optional());
const round2 = (n) => Math.round(n * 100) / 100;

const MODULES = {
  tasks: {
    table: 'tasks', twoWay: true, hasUpdatedAt: true, order: 'id',
    cols: ['id', 'title', 'notes', 'due_date', 'remind_at', 'done', 'completed_at', 'created_at', 'updated_at'],
    editable: ['title', 'notes', 'due_date', 'remind_at', 'done'], writable: ['title', 'notes', 'due_date', 'remind_at', 'done', 'completed_at'],
    bools: ['done'],
    schema: z.object({ id: idField, title: z.string().trim().min(1).max(200), notes: text(2000), due_date: date.nullish(), remind_at: text(40), done: bool }),
    derive(d) { if (d.done !== undefined) d.completed_at = d.done ? nowSql() : null; },
  },
  notes: {
    table: 'notes', twoWay: true, hasUpdatedAt: true, order: 'id',
    cols: ['id', 'title', 'body', 'created_at', 'updated_at'], editable: ['title', 'body'],
    schema: z.object({ id: idField, title: z.string().trim().min(1).max(200), body: z.string().max(20000).nullish().transform((v) => v ?? '') }),
  },
  expenses: {
    table: 'expenses', twoWay: true, hasUpdatedAt: true, order: 'id',
    cols: ['id', 'amount', 'category', 'note', 'spent_on', 'created_at', 'updated_at'], editable: ['amount', 'category', 'note', 'spent_on'],
    schema: z.object({
      id: idField, amount: num(z.coerce.number().positive().max(1e9)),
      category: z.string().trim().toLowerCase().min(1).max(40), note: text(500), spent_on: date.nullish(),
    }),
    derive(d, existing, ctx) {
      d.amount = round2(d.amount);
      if (!d.spent_on && !existing) d.spent_on = ctx.today;
      if (!d.spent_on) delete d.spent_on;
    },
  },
  habits: {
    table: 'habits', twoWay: true, hasUpdatedAt: true, order: 'id',
    cols: ['id', 'name', 'archived', 'created_at', 'updated_at'], editable: ['name', 'archived'], bools: ['archived'],
    schema: z.object({ id: idField, name: z.string().trim().min(1).max(80), archived: bool }),
  },
  habit_checkins: {
    table: 'habit_checkins', key: ['habit_id', 'date'], order: 'date, habit_id',
    cols: ['habit_id', 'date'], editable: ['habit_id', 'date'],
    schema: z.object({ habit_id: num(z.coerce.number().int().positive()), date }),
    check(userId, d) {
      if (!db.prepare('SELECT 1 FROM habits WHERE id = ? AND user_id = ?').get(d.habit_id, userId)) throw new Error('habit_id not found');
    },
  },
  balance: {
    table: 'balance_scores', key: ['week_start', 'area'], order: 'week_start, area',
    cols: ['week_start', 'area', 'score', 'note'], editable: ['week_start', 'area', 'score', 'note'],
    schema: z.object({ week_start: date, area: z.enum(AREAS), score: num(z.coerce.number().int().min(1).max(10)), note: text(1000) }),
  },
  limits: {
    table: 'limits', hasUpdatedAt: true, order: 'id',
    cols: ['id', 'name', 'category', 'max_minutes', 'active', 'created_at'], editable: ['name', 'category', 'max_minutes', 'active'], bools: ['active'],
    schema: z.object({
      id: idField, name: z.string().trim().min(1).max(80), category: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,40}$/),
      max_minutes: num(z.coerce.number().int().min(1).max(1440)), active: bool,
    }),
  },
  usage: {
    table: 'usage_log', order: 'id',
    cols: ['id', 'category', 'minutes', 'date', 'created_at'], editable: ['category', 'minutes', 'date'],
    schema: z.object({
      id: idField, category: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,40}$/),
      minutes: num(z.coerce.number().int().min(1).max(1440)), date,
    }),
  },
  budgets: {
    table: 'budgets', key: ['category'], order: 'category',
    cols: ['category', 'monthly_limit'], editable: ['category', 'monthly_limit'],
    schema: z.object({ category: z.string().trim().toLowerCase().min(1).max(40), monthly_limit: num(z.coerce.number().positive().max(1e9)) }),
  },
};
const NAMES = Object.keys(MODULES);
const TWO_WAY = NAMES.filter((n) => MODULES[n].twoWay);

function selectRows(userId, name) {
  const m = MODULES[name];
  return db.prepare(`SELECT ${m.cols.join(', ')} FROM ${m.table} WHERE user_id = ? ORDER BY ${m.order}`).all(userId);
}

// Insert new rows / update existing ones. A row with an `id` (or matching key) of yours updates it;
// everything else is inserted. Unknown or foreign ids are inserted as new rows, never overwritten.
function importRows(userId, name, rows, { today } = {}) {
  const m = MODULES[name];
  const writable = m.writable || m.editable;
  const result = { created: 0, updated: 0, unchanged: 0, errors: [] };
  const keyWhere = m.key && m.key.map((k) => `${k} = ?`).join(' AND ');

  db.transaction(() => {
    rows.forEach((raw, i) => {
      const rowNum = i + 2; // +1 header, +1 for 1-based
      const clean = {};
      for (const [k, v] of Object.entries(raw)) clean[k] = v === '' || v === undefined ? null : typeof v === 'string' ? unsanitizeCell(v.trim()) : v;
      const parsed = m.schema.safeParse(clean);
      if (!parsed.success) {
        result.errors.push({ row: rowNum, message: parsed.error.issues.map((x) => `${x.path.join('.') || 'row'}: ${x.message}`).join('; ') });
        return;
      }
      const data = { ...parsed.data };
      try {
        let existing = null;
        if (m.key) existing = db.prepare(`SELECT * FROM ${m.table} WHERE user_id = ? AND ${keyWhere}`).get(userId, ...m.key.map((k) => data[k]));
        else if (data.id) existing = db.prepare(`SELECT * FROM ${m.table} WHERE id = ? AND user_id = ?`).get(data.id, userId);
        if (m.check) m.check(userId, data);
        if (m.derive) m.derive(data, existing, { today });
        for (const k of Object.keys(data)) if (typeof data[k] === 'boolean') data[k] = data[k] ? 1 : 0;
        const keys = writable.filter((k) => data[k] !== undefined);

        if (existing) {
          const changed = keys.filter((k) => String(existing[k] ?? '') !== String(data[k] ?? ''));
          if (!changed.length) { result.unchanged += 1; return; }
          const where = m.key ? `user_id = ? AND ${keyWhere}` : 'user_id = ? AND id = ?';
          const whereVals = m.key ? m.key.map((k) => existing[k]) : [existing.id];
          db.prepare(`UPDATE ${m.table} SET ${changed.map((k) => `${k} = ?`).join(', ')}${m.hasUpdatedAt ? ", updated_at = datetime('now')" : ''} WHERE ${where}`)
            .run(...changed.map((k) => data[k]), userId, ...whereVals);
          result.updated += 1;
        } else {
          db.prepare(`INSERT INTO ${m.table} (user_id, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`).run(userId, ...keys.map((k) => data[k]));
          result.created += 1;
        }
      } catch (err) {
        result.errors.push({ row: rowNum, message: err.message && err.message.length < 120 && !/SQLITE/.test(err.message) ? err.message : 'Could not save this row' });
      }
    });
  })();
  return result;
}

module.exports = { MODULES, NAMES, TWO_WAY, selectRows, importRows };
