const { z } = require('zod');
const { isValidDate } = require('./dates');

const dateStr = z.string().refine(isValidDate, 'Must be a date as YYYY-MM-DD');
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM (24h)');
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{1,40}$/, 'Use letters, numbers, - or _ (max 40)');

module.exports = { z, dateStr, timeStr, slug };
