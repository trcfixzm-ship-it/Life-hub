const express = require('express');
const db = require('../db');
const { crudRouter } = require('../lib/crud');
const { z, dateStr } = require('../lib/schemas');
const { isValidDate, isValidMonth, monthBounds, monthOf, previousMonth, daysBetween } = require('../lib/dates');
const { userToday } = require('../lib/settings');

const createSchema = z.object({
  amount: z.number().positive().max(1e9),
  category: z.string().trim().toLowerCase().min(1).max(40),
  note: z.string().max(500).nullish(),
  spent_on: dateStr.optional(),
});
const round2 = (n) => Math.round(n * 100) / 100;

const crud = crudRouter({
  table: 'expenses',
  createSchema,
  updateSchema: createSchema.partial(),
  columns: ['amount', 'category', 'note', 'spent_on'],
  order: 'spent_on DESC, id DESC',
  filters(q) {
    const where = [], params = [];
    if (q.month !== undefined) {
      if (!isValidMonth(q.month)) return { error: 'month must be YYYY-MM' };
      const [f, t] = monthBounds(q.month);
      where.push('spent_on BETWEEN ? AND ?'); params.push(f, t);
    }
    for (const [key, op] of [['from', '>='], ['to', '<=']]) {
      if (q[key] !== undefined) {
        if (!isValidDate(q[key])) return { error: `${key} must be YYYY-MM-DD` };
        where.push(`spent_on ${op} ?`); params.push(q[key]);
      }
    }
    if (q.category) { where.push('category = ?'); params.push(String(q.category).toLowerCase()); }
    return { where, params };
  },
  beforeCreate(d, req) {
    d.amount = round2(d.amount);
    if (!d.spent_on) d.spent_on = userToday(req.user.id);
  },
  beforeUpdate(d) { if (d.amount !== undefined) d.amount = round2(d.amount); },
});

const router = express.Router();

// GET /expenses/summary?month=YYYY-MM
router.get('/summary', (req, res) => {
  const uid = req.user.id;
  const today = userToday(uid);
  const month = req.query.month ?? monthOf(today);
  if (!isValidMonth(month)) return res.status(400).json({ error: 'month must be YYYY-MM' });
  const [from, to] = monthBounds(month);
  const sum = (f, t) => db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM expenses WHERE user_id = ? AND spent_on BETWEEN ? AND ?').get(uid, f, t).s;

  const byCategory = db.prepare(
    'SELECT category, ROUND(SUM(amount), 2) AS total, COUNT(*) AS count FROM expenses WHERE user_id = ? AND spent_on BETWEEN ? AND ? GROUP BY category ORDER BY total DESC'
  ).all(uid, from, to);
  const budgets = new Map(db.prepare('SELECT category, monthly_limit FROM budgets WHERE user_id = ?').all(uid).map((b) => [b.category, b.monthly_limit]));

  const total = round2(sum(from, to));
  const [pf, pt] = monthBounds(previousMonth(month));
  const prevTotal = round2(sum(pf, pt));
  const elapsed = Math.max(1, month === monthOf(today) ? daysBetween(from, today) + 1 : daysBetween(from, to) + 1);

  const categories = byCategory.map((c) => {
    const budget = budgets.get(c.category) ?? null;
    const pct = budget ? Math.round((c.total / budget) * 100) : null;
    return { ...c, budget, percent_of_budget: pct, status: budget === null ? 'no_budget' : pct > 100 ? 'over' : pct >= 80 ? 'warning' : 'ok' };
  });

  res.json({
    month, total, previous_month_total: prevTotal,
    change_percent: prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null,
    daily_average: round2(total / elapsed),
    by_category: categories,
    over_budget: categories.filter((c) => c.status === 'over').map((c) => c.category),
  });
});

router.use(crud);

// ---- budgets ----
const budgets = express.Router();
const budgetSchema = z.object({
  category: z.string().trim().toLowerCase().min(1).max(40),
  monthly_limit: z.number().positive().max(1e9),
});
const { validate } = require('../middleware/validate');

budgets.get('/', (req, res) => {
  res.json({ items: db.prepare('SELECT category, monthly_limit FROM budgets WHERE user_id = ? ORDER BY category').all(req.user.id) });
});
budgets.put('/', validate(budgetSchema), (req, res) => {
  const { category, monthly_limit } = req.body;
  db.prepare('INSERT INTO budgets (user_id, category, monthly_limit) VALUES (?, ?, ?) ON CONFLICT(user_id, category) DO UPDATE SET monthly_limit = excluded.monthly_limit')
    .run(req.user.id, category, round2(monthly_limit));
  res.json({ category, monthly_limit: round2(monthly_limit) });
});
budgets.delete('/:category', (req, res) => {
  const info = db.prepare('DELETE FROM budgets WHERE user_id = ? AND category = ?').run(req.user.id, req.params.category.toLowerCase());
  if (!info.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = { expensesRouter: router, budgetsRouter: budgets };
