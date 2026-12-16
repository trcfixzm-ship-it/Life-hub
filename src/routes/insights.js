const express = require('express');
const asyncH = require('../middleware/async');
const { weeklySummary, ruleTips, coach } = require('../services/insights');

const router = express.Router();

// GET /insights/weekly -> stats for the last 7 days + rule-based tips
router.get('/weekly', (req, res) => {
  const summary = weeklySummary(req.user.id);
  res.json({ ...summary, tips: ruleTips(summary) });
});

// GET /insights/coach -> AI tips if ANTHROPIC_API_KEY is set, otherwise the same rule-based tips
router.get('/coach', asyncH(async (req, res) => res.json(await coach(req.user.id))));

module.exports = router;
