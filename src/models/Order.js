const mongoose = require('mongoose');
const { ORDER_STATUSES } = require('./constants');

const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    unit: { type: String, required: true },
    quantity: { type: Number, required: true, min: 0 },
    unitPrice: { type: Number, required: true, min: 0 },
    subtotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const statusEventSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: String,
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Each order is fulfilled by a single farmer; a cart spanning farmers becomes several orders.
    farmer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    items: { type: [orderItemSchema], validate: (v) => v.length > 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'NGN' },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending', index: true },
    statusHistory: [statusEventSchema],
    deliveryAddress: {
      address: String,
      state: String,
      lga: String,
      phone: String,
    },
    notes: String,
    payment: {
      provider: { type: String, default: 'paystack' },
      reference: { type: String, index: { unique: true, sparse: true } },
      accessCode: String,
      authorizationUrl: String,
      status: { type: String, enum: ['unpaid', 'pending', 'success', 'failed'], default: 'unpaid' },
      channel: String,
      paidAt: Date,
      amountPaid: Number,
    },
  },
  { timestamps: true }
);

orderSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Order', orderSchema);
