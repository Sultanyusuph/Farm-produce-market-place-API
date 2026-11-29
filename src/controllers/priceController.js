const priceService = require('../services/priceService');

async function trends(req, res) {
  const data = await priceService.trends(req.valid.query);
  res.json({ success: true, data });
}

async function market(req, res) {
  const data = await priceService.marketSummary(req.valid.query);
  res.json({ success: true, data });
}

module.exports = { trends, market };
