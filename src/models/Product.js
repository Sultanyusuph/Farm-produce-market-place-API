const mongoose = require('mongoose');
const { CATEGORIES, UNITS } = require('./constants');

const productSchema = new mongoose.Schema(
  {
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true },
    // Lower-cased name used to group listings of the same produce for price tracking.
    produceKey: { type: String, required: true, index: true },
    description: { type: String, trim: true, default: '' },
    category: { type: String, enum: CATEGORIES, required: true, index: true },
    unit: { type: String, enum: UNITS, required: true },
    pricePerUnit: { type: Number, required: true, min: 0 },
    quantityAvailable: { type: Number, required: true, min: 0 },
    minOrderQuantity: { type: Number, default: 1, min: 0 },
    location: {
      state: { type: String, trim: true, index: true },
      lga: { type: String, trim: true },
    },
    harvestDate: Date,
    isOrganic: { type: Boolean, default: false },
    images: [{ type: String, trim: true }],
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

productSchema.index({ name: 'text', description: 'text' }, { weights: { name: 5, description: 1 } });
productSchema.index({ category: 1, pricePerUnit: 1 });

productSchema.pre('validate', function setProduceKey() {
  if (this.name) this.produceKey = productSchema.statics.toProduceKey(this.name);
});

productSchema.statics.toProduceKey = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');

productSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Product', productSchema);
