const { crudRouter } = require('../lib/crud');
const { z, dateStr } = require('../lib/schemas');
const { isValidDate, nowSql } = require('../lib/dates');

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(2000).nullish(),
  due_date: dateStr.nullish(),
  remind_at: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'Must be an ISO date-time').nullish(),
  done: z.boolean().optional(),
});

module.exports = crudRouter({
  table: 'tasks',
  createSchema,
  updateSchema: createSchema.partial(),
  columns: ['title', 'notes', 'due_date', 'remind_at', 'done', 'completed_at'],
  order: 'done ASC, due_date IS NULL, due_date ASC, id DESC',
  filters(q) {
    const where = [], params = [];
    if (q.done !== undefined) { where.push('done = ?'); params.push(q.done === 'true' ? 1 : 0); }
    for (const [key, op] of [['due_before', '<='], ['due_after', '>=']]) {
      if (q[key] !== undefined) {
        if (!isValidDate(q[key])) return { error: `${key} must be YYYY-MM-DD` };
        where.push(`due_date ${op} ?`); params.push(q[key]);
      }
    }
    return { where, params };
  },
  beforeCreate(d) { if (d.done) d.completed_at = nowSql(); },
  beforeUpdate(d) { if (d.done !== undefined) d.completed_at = d.done ? nowSql() : null; },
  serialize: (r) => ({ ...r, done: !!r.done }),
});
