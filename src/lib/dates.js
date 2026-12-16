// Pure date helpers. Dates are 'YYYY-MM-DD' strings; arithmetic is done in UTC.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && toDateStr(d) === s;
}
const isValidMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

const todayStr = (offsetMinutes = 0) => toDateStr(new Date(Date.now() + offsetMinutes * 60000));

function addDays(s, n) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return toDateStr(d);
}
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);

// Monday of the week containing s.
function weekStart(s) {
  const dow = (new Date(`${s}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(s, -dow);
}

const monthOf = (s) => s.slice(0, 7);
function monthBounds(ym) {
  const from = `${ym}-01`;
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return [from, toDateStr(d)];
}
const previousMonth = (ym) => addDays(`${ym}-01`, -1).slice(0, 7);

const RANGE_DAYS = { week: 7, month: 30, quarter: 90 };

// SQLite datetime('now') format <-> JS
const nowSql = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const sqliteToMs = (s) => Date.parse(`${String(s).replace(' ', 'T')}Z`);

module.exports = {
  isValidDate, isValidMonth, todayStr, addDays, daysBetween, weekStart, monthOf, monthBounds,
  previousMonth, RANGE_DAYS, nowSql, sqliteToMs,
};
