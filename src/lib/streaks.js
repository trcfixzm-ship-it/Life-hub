const { addDays } = require('./dates');

// dates: array of 'YYYY-MM-DD'. A streak stays alive if today isn't done yet but yesterday was.
function currentStreak(dates, today) {
  const set = new Set(dates);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(d)) { n += 1; d = addDays(d, -1); }
  return n;
}

function longestStreak(dates) {
  const sorted = [...new Set(dates)].sort();
  let best = 0, run = 0, prev = null;
  for (const d of sorted) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }
  return best;
}

// Consecutive days (ending today) with usage <= max. totals: Map date -> minutes.
function underLimitStreak(totals, today, startDate, max) {
  let n = 0, d = today;
  while (d >= startDate && (totals.get(d) || 0) <= max) { n += 1; d = addDays(d, -1); }
  return n;
}

module.exports = { currentStreak, longestStreak, underLimitStreak };
