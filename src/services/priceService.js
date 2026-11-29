const PriceHistory = require('../models/PriceHistory');
const Product = require('../models/Product');

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const exactInsensitive = (s) => new RegExp(`^${escapeRegex(s.trim())}$`, 'i');

async function recordPrice(product, previousPrice = null) {
  return PriceHistory.create({
    product: product._id,
    farmer: product.farmer,
    produceKey: product.produceKey,
    category: product.category,
    unit: product.unit,
    state: product.location?.state,
    price: product.pricePerUnit,
    previousPrice,
  });
}

function rangeFilter(from, to) {
  if (!from && !to) return undefined;
  const r = {};
  if (from) r.$gte = from;
  if (to) r.$lte = to;
  return r;
}

const pctChange = (from, to) => (from ? Math.round(((to - from) / from) * 10000) / 100 : null);

async function productHistory(product, { from, to, limit }) {
  const filter = { product: product._id };
  const recordedAt = rangeFilter(from, to);
  if (recordedAt) filter.recordedAt = recordedAt;

  const points = await PriceHistory.find(filter)
    .sort({ recordedAt: 1 })
    .limit(limit)
    .select('price previousPrice recordedAt -_id')
    .lean();

  const prices = points.map((p) => p.price);
  const summary = points.length
    ? {
        current: product.pricePerUnit,
        first: prices[0],
        min: Math.min(...prices),
        max: Math.max(...prices),
        changes: points.length - 1,
        changePercent: pctChange(prices[0], product.pricePerUnit),
      }
    : null;

  return { product: { id: product._id, name: product.name, unit: product.unit }, summary, points };
}

// Average/min/max of recorded price points per time bucket, split by unit (a kg and a bag are not comparable).
async function trends({ produce, category, unit, state, interval, from, to }) {
  const match = {};
  if (produce) match.produceKey = Product.toProduceKey(produce);
  if (category) match.category = category;
  if (unit) match.unit = unit;
  if (state) match.state = exactInsensitive(state);
  const recordedAt = rangeFilter(from, to);
  if (recordedAt) match.recordedAt = recordedAt;

  const rows = await PriceHistory.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          unit: '$unit',
          period: { $dateTrunc: { date: '$recordedAt', unit: interval, startOfWeek: 'monday' } },
        },
        avgPrice: { $avg: '$price' },
        minPrice: { $min: '$price' },
        maxPrice: { $max: '$price' },
        samples: { $sum: 1 },
      },
    },
    { $sort: { '_id.unit': 1, '_id.period': 1 } },
  ]);

  const byUnit = {};
  for (const r of rows) {
    (byUnit[r._id.unit] ||= []).push({
      period: r._id.period,
      avgPrice: Math.round(r.avgPrice * 100) / 100,
      minPrice: r.minPrice,
      maxPrice: r.maxPrice,
      samples: r.samples,
    });
  }

  return Object.entries(byUnit).map(([u, series]) => ({
    unit: u,
    changePercent: series.length > 1 ? pctChange(series[0].avgPrice, series[series.length - 1].avgPrice) : null,
    series,
  }));
}

// Snapshot of current asking prices across active, in-stock listings.
async function marketSummary({ category, state, produce }) {
  const match = { isActive: true, quantityAvailable: { $gt: 0 } };
  if (category) match.category = category;
  if (state) match['location.state'] = exactInsensitive(state);
  if (produce) match.produceKey = Product.toProduceKey(produce);

  const rows = await Product.aggregate([
    { $match: match },
    {
      $group: {
        _id: { produce: '$produceKey', unit: '$unit', category: '$category' },
        avgPrice: { $avg: '$pricePerUnit' },
        minPrice: { $min: '$pricePerUnit' },
        maxPrice: { $max: '$pricePerUnit' },
        listings: { $sum: 1 },
        totalQuantity: { $sum: '$quantityAvailable' },
      },
    },
    { $sort: { '_id.category': 1, '_id.produce': 1, '_id.unit': 1 } },
  ]);

  return rows.map((r) => ({
    produce: r._id.produce,
    category: r._id.category,
    unit: r._id.unit,
    avgPrice: Math.round(r.avgPrice * 100) / 100,
    minPrice: r.minPrice,
    maxPrice: r.maxPrice,
    listings: r.listings,
    totalQuantity: r.totalQuantity,
  }));
}

module.exports = { recordPrice, productHistory, trends, marketSummary };
