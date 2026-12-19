const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

// Is "now" inside the user's quiet hours? Handles overnight windows like 22:00 -> 06:00.
function isQuietNow({ quiet_start, quiet_end, tz_offset_minutes = 0 }, nowMs = Date.now()) {
  if (!quiet_start || !quiet_end) return false;
  const local = (((Math.floor(nowMs / 60000) + tz_offset_minutes) % 1440) + 1440) % 1440;
  const s = toMinutes(quiet_start), e = toMinutes(quiet_end);
  if (s === e) return false;
  return s < e ? local >= s && local < e : local >= s || local < e;
}

module.exports = { isQuietNow };
