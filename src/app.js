const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const { requireAuth: auth } = require('./middleware/auth');

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);

app.use(helmet());

// Optional CORS allow-list (only needed if a browser app on ANOTHER origin calls this API).
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && config.corsOrigins.includes(origin)) {
    res.set({
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    });
    if (req.method === 'OPTIONS') return res.status(204).end();
  }
  next();
});

app.use(rateLimit({
  windowMs: 60 * 1000, limit: process.env.NODE_ENV === 'test' ? 100000 : 300,
  standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' },
}));
app.use(express.json({ limit: '100kb' }));

// Web dashboard (static files in /public)
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.use('/auth', require('./routes/auth'));

app.use('/admin', require('./routes/admin'));

const saas = require('./saas');
app.use(saas.router);
app.use(['/tasks', '/notes', '/expenses', '/budgets', '/habits', '/balance', '/goals', '/limits', '/usage', '/insights', '/export', '/import', '/integrations'], auth, saas.paid);
const { expensesRouter, budgetsRouter } = require('./routes/expenses');
const { balanceRouter, goalsRouter } = require('./routes/balance');
const { limitsRouter, usageRouter, settingsRouter } = require('./routes/limits');

app.use('/tasks', auth, require('./routes/tasks'));
app.use('/notes', auth, require('./routes/notes'));
app.use('/expenses', auth, expensesRouter);
app.use('/budgets', auth, budgetsRouter);
app.use('/habits', auth, require('./routes/habits'));
app.use('/balance', auth, balanceRouter);
app.use('/goals', auth, goalsRouter);
app.use('/limits', auth, limitsRouter);
app.use('/usage', auth, usageRouter);
app.use('/settings', auth, settingsRouter);
app.use('/insights', auth, require('./routes/insights'));
app.use(require('./routes/spreadsheet')); // /export, /import, /integrations (auth applied per route)

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  if (err.status === 501) return res.status(501).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
