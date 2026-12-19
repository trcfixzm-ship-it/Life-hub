const db = require('../db');
const { userToday } = require('../lib/settings');
const { addDays, weekStart, RANGE_DAYS } = require('../lib/dates');
const { AREAS, round1, combine, trend, weakestAreas } = require('../lib/scores');
const { computeSignals } = require('./signals');

function buildReport(userId, rangeName = 'month') {
  const days = RANGE_DAYS[rangeName];
  const to = userToday(userId);
  const from = addDays(to, -(days - 1));

  const rows = db.prepare(
    'SELECT week_start, area, score FROM balance_scores WHERE user_id = ? AND week_start >= ? AND week_start <= ? ORDER BY week_start'
  ).all(userId, weekStart(from), to);
  const signals = computeSignals(userId, from, to);

  const areas = {};
  for (const area of AREAS) {
    const points = rows.filter((r) => r.area === area).map((r) => ({ week_start: r.week_start, score: r.score }));
    const average = points.length ? round1(points.reduce((a, p) => a + p.score, 0) / points.length) : null;
    const auto = signals[area] || null;
    areas[area] = {
      manual: { points, average, latest: points.length ? points[points.length - 1].score : null, trend: trend(points.map((p) => p.score)) },
      auto,
      combined: combine(average, auto && auto.score),
    };
  }

  const combinedByArea = Object.fromEntries(AREAS.map((a) => [a, areas[a].combined]));
  const goals = db.prepare('SELECT area, target_score, description FROM goals WHERE user_id = ? ORDER BY area').all(userId).map((g) => {
    const current = combinedByArea[g.area];
    return { ...g, current, gap: current === null ? null : round1(g.target_score - current) };
  });

  return { range: rangeName, from, to, areas, weakest: weakestAreas(combinedByArea), goals };
}

module.exports = { buildReport };
