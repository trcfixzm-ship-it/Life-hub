const db = require('../db');
const config = require('../config');
const { userToday } = require('../lib/settings');
const { addDays, weekStart } = require('../lib/dates');
const { buildReport } = require('./balance');
const { limitStatuses } = require('./limits');
const { limitOverview } = require('./signals');

function weeklySummary(userId) {
  const today = userToday(userId);
  const from = addDays(today, -6);
  const prevFrom = addDays(today, -13), prevTo = addDays(today, -7);
  const report = buildReport(userId, 'week');

  const activeHabits = db.prepare('SELECT COUNT(*) AS n FROM habits WHERE user_id = ? AND archived = 0').get(userId).n;
  const checkins = db.prepare(
    'SELECT COUNT(*) AS n FROM habit_checkins hc JOIN habits h ON h.id = hc.habit_id WHERE hc.user_id = ? AND h.archived = 0 AND hc.date BETWEEN ? AND ?'
  ).get(userId, from, today).n;

  const spend = (f, t) => db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM expenses WHERE user_id = ? AND spent_on BETWEEN ? AND ?').get(userId, f, t).s;
  const thisWeek = Math.round(spend(from, today) * 100) / 100;
  const lastWeek = Math.round(spend(prevFrom, prevTo) * 100) / 100;
  const top = db.prepare('SELECT category, ROUND(SUM(amount), 2) AS total FROM expenses WHERE user_id = ? AND spent_on BETWEEN ? AND ? GROUP BY category ORDER BY total DESC LIMIT 1').get(userId, from, today);

  const completed = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE user_id = ? AND done = 1 AND date(completed_at) BETWEEN ? AND ?").get(userId, from, today).n;
  const overdue = db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE user_id = ? AND done = 0 AND due_date < ?').get(userId, today).n;
  const open = db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE user_id = ? AND done = 0').get(userId).n;

  const lo = limitOverview(userId, from, today);
  const statuses = limitStatuses(userId, today).limits;
  const checkedIn = Object.values(report.areas).some((a) => a.manual.points.some((p) => p.week_start === weekStart(today)));

  return {
    period: { from, to: today },
    balance: { weakest: report.weakest, goals: report.goals, checked_in_this_week: checkedIn },
    habits: { active: activeHabits, checkins, completion_rate: activeHabits ? Math.round((checkins / (activeHabits * 7)) * 100) : null },
    spending: { this_week: thisWeek, last_week: lastWeek, top_category: top ? top.category : null },
    tasks: { completed, overdue, open },
    screen_time: {
      limit_days_exceeded: lo ? lo.exceededDays : 0,
      exceeded_categories: lo ? lo.byLimit.filter((b) => b.exceeded_days > 0).map((b) => b.category) : [],
      limits_over_today: statuses.filter((s) => s.status === 'exceeded').length,
    },
  };
}

function ruleTips(s) {
  const tips = [];
  if (!s.balance.checked_in_this_week) tips.push('Do your weekly life-balance check-in so the report reflects how you actually feel.');
  if (s.balance.weakest[0]) tips.push(`Your weakest area is ${s.balance.weakest[0].area} (${s.balance.weakest[0].score}/10). Pick one small action for it this week.`);
  for (const g of s.balance.goals) if (g.gap !== null && g.gap > 0) { tips.push(`You're ${g.gap} points below your ${g.area} goal of ${g.target_score}.`); break; }
  if (s.habits.completion_rate !== null && s.habits.completion_rate < 50) tips.push(`Habit completion was ${s.habits.completion_rate}%. Try shrinking your habits so they are easy to do daily.`);
  if (s.screen_time.limit_days_exceeded > 0) tips.push(`You went over a screen limit ${s.screen_time.limit_days_exceeded} time(s) (${s.screen_time.exceeded_categories.join(', ')}). Consider moving the app off your home screen or setting quiet hours.`);
  if (s.spending.last_week > 0 && s.spending.this_week > s.spending.last_week * 1.2) tips.push(`Spending is up ${Math.round((s.spending.this_week / s.spending.last_week - 1) * 100)}% on last week${s.spending.top_category ? `, mostly ${s.spending.top_category}` : ''}.`);
  if (s.tasks.overdue >= 3) tips.push(`${s.tasks.overdue} tasks are overdue. Reschedule or drop the ones that no longer matter.`);
  if (!tips.length) tips.push('Nice, nothing is slipping this week. Keep your routine going.');
  return tips.slice(0, 5);
}

// AI coach: sends ONLY the aggregated numbers above (no titles, notes or free text).
async function aiTips(summary) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': config.anthropicKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: config.anthropicModel,
      max_tokens: 600,
      system: 'You are a kind, practical life-balance coach. You receive one week of aggregated stats as JSON. Reply with ONLY a JSON array of 3 to 5 short, specific tips (strings) based strictly on the data. No medical advice, no markdown.',
      messages: [{ role: 'user', content: JSON.stringify(summary) }],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = await res.json();
  const text = (data.content || []).map((c) => c.text || '').join('').replace(/```json|```/g, '').trim();
  const tips = JSON.parse(text);
  if (!Array.isArray(tips) || !tips.every((t) => typeof t === 'string')) throw new Error('Bad coach output');
  return tips.slice(0, 5).map((t) => t.slice(0, 300));
}

async function coach(userId) {
  const summary = weeklySummary(userId);
  if (config.anthropicKey) {
    try { return { source: 'ai', tips: await aiTips(summary) }; } catch (err) { console.error('AI coach failed, using rules:', err.message); }
  }
  return { source: 'rules', tips: ruleTips(summary) };
}

module.exports = { weeklySummary, ruleTips, coach };
