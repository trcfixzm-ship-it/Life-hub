const db = require('../db');
const { getSettings } = require('../lib/settings');
const { isQuietNow } = require('../lib/quiet');
const { addDays } = require('../lib/dates');
const { underLimitStreak } = require('../lib/streaks');

const WARN_AT = 0.8; // 80% of the limit
const ACTIONS = { ok: 'none', warning: 'notify', exceeded: 'delay_or_block' };

const classify = (used, max) => (used > max || max === 0 ? 'exceeded' : used >= max * WARN_AT ? 'warning' : 'ok');

function totalsByDay(userId, category, from, to) {
  const rows = db.prepare(
    'SELECT date, SUM(minutes) AS m FROM usage_log WHERE user_id = ? AND category = ? AND date BETWEEN ? AND ? GROUP BY date'
  ).all(userId, category, from, to);
  return new Map(rows.map((r) => [r.date, r.m]));
}

// The API tracks and decides; the client (extension/app) performs the notify/delay/block.
function limitStatuses(userId, date, { category } = {}) {
  const settings = getSettings(userId);
  const quiet = isQuietNow(settings);
  const rows = category
    ? db.prepare('SELECT * FROM limits WHERE user_id = ? AND active = 1 AND category = ? ORDER BY id').all(userId, category)
    : db.prepare('SELECT * FROM limits WHERE user_id = ? AND active = 1 ORDER BY id').all(userId);

  const rules = db.prepare("SELECT r.* FROM family_rules r JOIN members m ON m.user_id = r.user_id AND m.role = 'child' WHERE r.user_id = ?").all(userId);
  for (const r of rules) {
    if (!category || r.category === category) rows.push({ id: `family-${r.category}`, name: `Family rule: ${r.category}`, category: r.category, max_minutes: r.max_minutes, created_at: date });
  }

  const limits = rows.map((l) => {
    const created = l.created_at.slice(0, 10);
    const start = created < date ? created : date;
    const totals = totalsByDay(userId, l.category, addDays(date, -60) > start ? addDays(date, -60) : start, date);
    const used = totals.get(date) || 0;
    let status = classify(used, l.max_minutes);
    let action = ACTIONS[status];
    let reason = status === 'ok' ? null : 'limit';
    if (quiet && status !== 'exceeded') { action = 'delay_or_block'; reason = 'quiet_hours'; }
    return {
      id: l.id, name: l.name, category: l.category, max_minutes: l.max_minutes,
      used_minutes: used,
      remaining_minutes: Math.max(0, l.max_minutes - used),
      percent: l.max_minutes ? Math.round((used / l.max_minutes) * 100) : 100,
      status, action, reason,
      streak_days: underLimitStreak(totals, date, start, l.max_minutes),
    };
  });

  return {
    date,
    quiet_hours: { configured: !!(settings.quiet_start && settings.quiet_end), active: quiet, start: settings.quiet_start, end: settings.quiet_end },
    limits,
  };
}

module.exports = { limitStatuses, classify, WARN_AT };
