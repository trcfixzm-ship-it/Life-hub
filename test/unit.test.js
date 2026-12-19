const { test } = require('node:test');
const assert = require('node:assert');
const dates = require('../src/lib/dates');
const { currentStreak, longestStreak, underLimitStreak } = require('../src/lib/streaks');
const { isQuietNow } = require('../src/lib/quiet');
const scores = require('../src/lib/scores');
const { toCsv, parseCsv, unsanitizeCell } = require('../src/lib/csv');

test('dates: validation and arithmetic', () => {
  assert.ok(dates.isValidDate('2026-02-28'));
  assert.ok(!dates.isValidDate('2026-02-30'));
  assert.ok(!dates.isValidDate('26-1-1'));
  assert.strictEqual(dates.addDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(dates.addDays('2026-03-01', -1), '2026-02-28');
  assert.strictEqual(dates.daysBetween('2026-12-01', '2026-12-16'), 15);
  assert.strictEqual(dates.weekStart('2026-12-16'), '2026-12-14'); // Wednesday -> Monday
  assert.strictEqual(dates.weekStart('2026-12-20'), '2026-12-14'); // Sunday -> Monday
  assert.deepStrictEqual(dates.monthBounds('2026-02'), ['2026-02-01', '2026-02-28']);
  assert.strictEqual(dates.previousMonth('2026-01'), '2025-12');
});

test('streaks', () => {
  assert.strictEqual(currentStreak(['2026-12-14', '2026-12-15', '2026-12-16'], '2026-12-16'), 3);
  assert.strictEqual(currentStreak(['2026-12-14', '2026-12-15'], '2026-12-16'), 2); // today not done yet
  assert.strictEqual(currentStreak(['2026-12-10'], '2026-12-16'), 0);
  assert.strictEqual(longestStreak(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-10', '2026-12-11']), 3);
  const totals = new Map([['2026-12-16', 40], ['2026-12-15', 60], ['2026-12-14', 10]]);
  assert.strictEqual(underLimitStreak(totals, '2026-12-16', '2026-12-10', 45), 1);
  assert.strictEqual(underLimitStreak(new Map(), '2026-12-16', '2026-12-14', 45), 3);
});

test('quiet hours, including overnight windows and time zones', () => {
  const at = (iso) => Date.parse(iso);
  const s = { quiet_start: '22:00', quiet_end: '06:00', tz_offset_minutes: 0 };
  assert.ok(isQuietNow(s, at('2026-12-16T23:30:00Z')));
  assert.ok(isQuietNow(s, at('2026-12-16T05:59:00Z')));
  assert.ok(!isQuietNow(s, at('2026-12-16T12:00:00Z')));
  assert.ok(isQuietNow({ ...s, tz_offset_minutes: 120 }, at('2026-12-16T20:30:00Z'))); // 22:30 local
  assert.ok(!isQuietNow({ quiet_start: null, quiet_end: null }, Date.now()));
  assert.ok(isQuietNow({ quiet_start: '13:00', quiet_end: '14:00' }, at('2026-12-16T13:30:00Z')));
});

test('scores', () => {
  assert.strictEqual(scores.rateToScore(0), 1);
  assert.strictEqual(scores.rateToScore(1), 10);
  assert.strictEqual(scores.rateToScore(0.5), 5.5);
  assert.strictEqual(scores.combine(8, 4), 6);
  assert.strictEqual(scores.combine(null, 4), 4);
  assert.strictEqual(scores.combine(null, null), null);
  assert.strictEqual(scores.trend([5, 6, 8]), 3);
  assert.deepStrictEqual(scores.weakestAreas({ a: 7, b: 3, c: null, d: 5 }, 2), [{ area: 'b', score: 3 }, { area: 'd', score: 5 }]);
});

test('csv round trip, quoting and formula-injection protection', () => {
  const rows = [{ id: 1, title: 'Buy milk, eggs', notes: 'say "hi"\nnew line' }, { id: 2, title: '=HYPERLINK("http://evil")', notes: null }, { id: 3, title: '-5', notes: '- list item' }];
  const csv = toCsv(['id', 'title', 'notes'], rows);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes("'=HYPERLINK"));   // neutralised
  assert.ok(csv.includes(',-5,'));            // plain negative numbers untouched
  const { header, rows: back } = parseCsv(csv);
  assert.deepStrictEqual(header, ['id', 'title', 'notes']);
  assert.strictEqual(back[0].title, 'Buy milk, eggs');
  assert.strictEqual(back[0].notes, 'say "hi"\nnew line');
  assert.strictEqual(unsanitizeCell(back[1].title), '=HYPERLINK("http://evil")');
  assert.strictEqual(back[2].title, '-5');
});

test('csv parser handles CRLF, blank lines and missing trailing newline', () => {
  const { rows } = parseCsv('a,b\r\n1,2\r\n\r\n3,4');
  assert.deepStrictEqual(rows, [{ a: '1', b: '2' }, { a: '3', b: '4' }]);
});
