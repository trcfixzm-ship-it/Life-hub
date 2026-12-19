const db = require('../db');
const { todayStr } = require('./dates');

function getSettings(userId) {
  return (
    db.prepare('SELECT tz_offset_minutes, quiet_start, quiet_end FROM user_settings WHERE user_id = ?').get(userId) ||
    { tz_offset_minutes: 0, quiet_start: null, quiet_end: null }
  );
}
const userToday = (userId) => todayStr(getSettings(userId).tz_offset_minutes);

module.exports = { getSettings, userToday };
