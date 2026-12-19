// "Auto" life-balance scores computed from real data. They are blended with the user's own
// weekly check-in scores:
//   health <- completed habits   career <- finished tasks
//   money  <- budgets respected  rest   <- heavy scrolling / exceeded limits lower it
const db = require('../db');
const { addDays, daysBetween, monthBounds, monthOf } = require('../lib/dates');
const { rateToScore } = require('../lib/scores');

function limitOverview(userId, from, to) {
  const limits = db.prepare('SELECT * FROM limits WHERE user_id = ? AND active = 1').all(userId);
  const logged = db.prepare('SELECT COUNT(*) AS n FROM usage_log WHERE user_id = ? AND date BETWEEN ? AND ?').get(userId, from, to).n;
  if (!limits.length || !logged) return null;

  const usage = new Map();
  for (const r of db.prepare('SELECT category, date, SUM(minutes) AS m FROM usage_log WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY category, date').all(userId, from, to)) {
    if (!usage.has(r.category)) usage.set(r.category, new Map());
    usage.get(r.category).set(r.date, r.m);
  }
  let limitDays = 0, exceeded = 0;
  const byLimit = limits.map((l) => {
    const created = l.created_at.slice(0, 10);
    const start = created > from ? created : from;
    let ex = 0;
    for (let d = start; d <= to; d = addDays(d, 1)) {
      limitDays += 1;
      if ((usage.get(l.category)?.get(d) || 0) > l.max_minutes) { ex += 1; exceeded += 1; }
    }
    return { category: l.category, exceeded_days: ex };
  });
  return { limitDays, exceededDays: exceeded, byLimit };
}

function computeSignals(userId, from, to) {
  const days = daysBetween(from, to) + 1;
  const out = { health: null, career: null, money: null, rest: null };

  const habits = db.prepare('SELECT COUNT(*) AS n FROM habits WHERE user_id = ? AND archived = 0').get(userId).n;
  if (habits) {
    const c = db.prepare(
      'SELECT COUNT(*) AS n FROM habit_checkins hc JOIN habits h ON h.id = hc.habit_id WHERE hc.user_id = ? AND h.archived = 0 AND hc.date BETWEEN ? AND ?'
    ).get(userId, from, to).n;
    const possible = habits * days;
    out.health = { score: rateToScore(c / possible), basis: `${c} of ${possible} possible habit check-ins` };
  }

  const tasks = db.prepare(
    `SELECT done FROM tasks WHERE user_id = ? AND (
       (due_date BETWEEN ? AND ?) OR (due_date IS NULL AND date(created_at) BETWEEN ? AND ?) OR (date(completed_at) BETWEEN ? AND ?))`
  ).all(userId, from, to, from, to, from, to);
  if (tasks.length) {
    const done = tasks.filter((t) => t.done).length;
    out.career = { score: rateToScore(done / tasks.length), basis: `${done} of ${tasks.length} tasks finished` };
  }

  const budgets = db.prepare('SELECT category, monthly_limit FROM budgets WHERE user_id = ?').all(userId);
  if (budgets.length) {
    const [mf, mt] = monthBounds(monthOf(to));
    const spend = new Map(db.prepare('SELECT category, SUM(amount) AS s FROM expenses WHERE user_id = ? AND spent_on BETWEEN ? AND ? GROUP BY category').all(userId, mf, mt).map((r) => [r.category, r.s]));
    const within = budgets.filter((b) => (spend.get(b.category) || 0) <= b.monthly_limit).length;
    out.money = { score: rateToScore(within / budgets.length), basis: `${within} of ${budgets.length} budgets within limit this month` };
  }

  const lo = limitOverview(userId, from, to);
  if (lo) {
    out.rest = { score: rateToScore(1 - lo.exceededDays / lo.limitDays), basis: `screen limits exceeded on ${lo.exceededDays} of ${lo.limitDays} limit-days` };
  }
  return out;
}

module.exports = { computeSignals, limitOverview };
