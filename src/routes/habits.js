const express = require('express');
const db = require('../db');
const { crudRouter } = require('../lib/crud');
const { z, dateStr } = require('../lib/schemas');
const { addDays, isValidDate } = require('../lib/dates');
const { userToday } = require('../lib/settings');
const { currentStreak, longestStreak } = require('../lib/streaks');

const createSchema = z.object({ name: z.string().trim().min(1).max(80), archived: z.boolean().optional() });

function view(habit, dates, today) {
  const set = new Set(dates);
  return {
    id: habit.id,
    name: habit.name,
    archived: !!habit.archived,
    done_today: set.has(today),
    current_streak: currentStreak(dates, today),
    longest_streak: longestStreak(dates),
    last_7_days: Array.from({ length: 7 }, (_, i) => set.has(addDays(today, i - 6))),
    checkins_30d: dates.filter((d) => d > addDays(today, -30)).length,
  };
}
function datesFor(userId, habitId) {
  return db.prepare('SELECT date FROM habit_checkins WHERE user_id = ? AND habit_id = ?').all(userId, habitId).map((r) => r.date);
}
function ownHabit(req, res) {
  const id = Number(req.params.id);
  const habit = Number.isInteger(id) ? db.prepare('SELECT * FROM habits WHERE id = ? AND user_id = ?').get(id, req.user.id) : null;
  if (!habit) res.status(404).json({ error: 'Not found' });
  return habit;
}

const router = express.Router();

// GET /habits  (active by default; ?archived=true for archived) with streaks
router.get('/', (req, res) => {
  const uid = req.user.id;
  const today = userToday(uid);
  const habits = db.prepare('SELECT * FROM habits WHERE user_id = ? AND archived = ? ORDER BY id').all(uid, req.query.archived === 'true' ? 1 : 0);
  const byHabit = new Map();
  for (const c of db.prepare('SELECT habit_id, date FROM habit_checkins WHERE user_id = ?').all(uid)) {
    if (!byHabit.has(c.habit_id)) byHabit.set(c.habit_id, []);
    byHabit.get(c.habit_id).push(c.date);
  }
  res.json({ today, items: habits.map((h) => view(h, byHabit.get(h.id) || [], today)) });
});

// POST /habits/:id/checkin  { date? }   (defaults to today, can backfill past days)
router.post('/:id/checkin', (req, res) => {
  const habit = ownHabit(req, res); if (!habit) return;
  const today = userToday(req.user.id);
  const date = req.body && req.body.date ? req.body.date : today;
  if (!isValidDate(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  if (date > today) return res.status(400).json({ error: 'Cannot check in for a future date' });
  db.prepare('INSERT OR IGNORE INTO habit_checkins (habit_id, user_id, date) VALUES (?, ?, ?)').run(habit.id, req.user.id, date);
  res.status(201).json(view(habit, datesFor(req.user.id, habit.id), today));
});

router.delete('/:id/checkin/:date', (req, res) => {
  const habit = ownHabit(req, res); if (!habit) return;
  if (!isValidDate(req.params.date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  db.prepare('DELETE FROM habit_checkins WHERE habit_id = ? AND user_id = ? AND date = ?').run(habit.id, req.user.id, req.params.date);
  res.json(view(habit, datesFor(req.user.id, habit.id), userToday(req.user.id)));
});

router.use(crudRouter({
  table: 'habits',
  createSchema,
  updateSchema: createSchema.partial(),
  columns: ['name', 'archived'],
  order: 'id',
  serialize: (r) => ({ ...r, archived: !!r.archived }),
}));

module.exports = router;
