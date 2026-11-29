const mongoose = require('mongoose');
const { CATEGORIES, UNITS } = require('./constants');

// One row per price point: written when a listing is created and whenever its price changes.
// Name/category/unit/state are copied so trend queries don't need joins and survive listing deletion.
const priceHistorySchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  produceKey: { type: String, required: true },
  category: { type: String, enum: CATEGORIES, required: true },
  unit: { type: String, enum: UNITS, required: true },
  state: { type: String },
  price: { type: Number, required: true, min: 0 },
  previousPrice: { type: Number, default: null },
  recordedAt: { type: Date, default: Date.now },
});

priceHistorySchema.index({ produceKey: 1, unit: 1, recordedAt: -1 });
priceHistorySchema.index({ category: 1, recordedAt: -1 });
priceHistorySchema.index({ product: 1, recordedAt: -1 });

module.exports = mongoose.model('PriceHistory', priceHistorySchema);
