const Order = require('../models/Order');
const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const { round2, toKobo } = require('../utils/money');

/**
 * Reserves stock with conditional atomic decrements so two buyers can't oversell a listing.
 * On any failure the decrements already made are rolled back. (Avoids requiring a replica set
 * for multi-document transactions.)
 */
async function reserveStock(items) {
  const reserved = [];
  try {
    for (const { product, quantity } of items) {
      const updated = await Product.findOneAndUpdate(
        { _id: product, isActive: true, quantityAvailable: { $gte: quantity } },
        { $inc: { quantityAvailable: -quantity } },
        { returnDocument: 'after' }
      );
      if (!updated) throw new AppError(`Insufficient stock for product ${product}`, 409);
      reserved.push({ product, quantity });
    }
  } catch (err) {
    await releaseStock(reserved);
    throw err;
  }
}

async function releaseStock(items) {
  await Promise.all(
    items.map(({ product, quantity }) => Product.updateOne({ _id: product }, { $inc: { quantityAvailable: quantity } }))
  );
}

async function createOrder(buyer, { items, deliveryAddress, notes }) {
  const ids = items.map((i) => i.product);
  const products = await Product.find({ _id: { $in: ids }, isActive: true });
  const byId = new Map(products.map((p) => [p._id.toString(), p]));

  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw new AppError(`Products not found or unavailable: ${missing.join(', ')}`, 404);

  const farmers = new Set(products.map((p) => p.farmer.toString()));
  if (farmers.size > 1) {
    throw new AppError('All items in an order must come from the same farmer; place separate orders per farmer', 400);
  }
  const [farmer] = farmers;
  if (farmer === buyer._id.toString()) throw new AppError('You cannot order your own produce', 400);

  const lines = items.map(({ product, quantity }) => {
    const p = byId.get(product);
    if (quantity < (p.minOrderQuantity || 0)) {
      throw new AppError(`Minimum order for ${p.name} is ${p.minOrderQuantity} ${p.unit}`, 400);
    }
    if (quantity > p.quantityAvailable) {
      throw new AppError(`Only ${p.quantityAvailable} ${p.unit} of ${p.name} available`, 409);
    }
    return {
      product: p._id,
      name: p.name,
      unit: p.unit,
      quantity,
      unitPrice: p.pricePerUnit,
      subtotal: round2(p.pricePerUnit * quantity),
    };
  });

  const totalAmount = round2(lines.reduce((sum, l) => sum + l.subtotal, 0));
  await reserveStock(items);

  try {
    return await Order.create({
      buyer: buyer._id,
      farmer,
      items: lines,
      totalAmount,
      deliveryAddress,
      notes,
      statusHistory: [{ status: 'pending', by: buyer._id }],
    });
  } catch (err) {
    await releaseStock(items);
    throw err;
  }
}

// Allowed transitions and who may make them.
const TRANSITIONS = {
  pending: { cancelled: ['buyer', 'farmer', 'admin'] },
  paid: { processing: ['farmer', 'admin'], cancelled: ['admin'] },
  processing: { shipped: ['farmer', 'admin'], cancelled: ['admin'] },
  shipped: { delivered: ['farmer', 'buyer', 'admin'] },
  delivered: {},
  cancelled: {},
};

async function changeStatus(order, user, nextStatus, note) {
  const allowedRoles = TRANSITIONS[order.status]?.[nextStatus];
  if (!allowedRoles) throw new AppError(`Cannot move an order from ${order.status} to ${nextStatus}`, 400);

  const actingAs =
    user.role === 'admin'
      ? 'admin'
      : order.buyer.equals(user._id)
        ? 'buyer'
        : order.farmer.equals(user._id)
          ? 'farmer'
          : null;
  if (!actingAs || !allowedRoles.includes(actingAs)) {
    throw new AppError(`Only ${allowedRoles.join(' or ')} can mark this order ${nextStatus}`, 403);
  }

  // Conditional update guards against concurrent changes (e.g. payment landing during a cancel).
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    { $set: { status: nextStatus }, $push: { statusHistory: { status: nextStatus, by: user._id, note } } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new AppError('Order was modified by another request; reload and try again', 409);

  if (nextStatus === 'cancelled') await releaseStock(updated.items);
  return updated;
}

/**
 * Applies a verified Paystack transaction to its order. Idempotent: safe to call from both the
 * verify endpoint and the webhook, in any order, any number of times.
 */
async function applyPayment(tx) {
  const order = await Order.findOne({ 'payment.reference': tx.reference });
  if (!order) throw new AppError('No order matches this payment reference', 404);
  if (order.payment.status === 'success') return order;

  if (tx.status !== 'success') {
    if (['failed', 'abandoned', 'reversed'].includes(tx.status) && order.status === 'pending') {
      order.payment.status = 'failed';
      await order.save();
    }
    return order;
  }

  const expected = toKobo(order.totalAmount);
  if (Number(tx.amount) < expected || (tx.currency && tx.currency !== order.currency)) {
    order.payment.status = 'failed';
    order.statusHistory.push({
      status: order.status,
      note: `Payment mismatch: received ${tx.amount} ${tx.currency}, expected ${expected} ${order.currency} (kobo)`,
    });
    await order.save();
    throw new AppError('Payment amount does not match order total', 400);
  }

  const paymentFields = {
    'payment.status': 'success',
    'payment.channel': tx.channel,
    'payment.paidAt': tx.paid_at ? new Date(tx.paid_at) : new Date(),
    'payment.amountPaid': Number(tx.amount) / 100,
  };

  const paid = await Order.findOneAndUpdate(
    { _id: order._id, status: 'pending' },
    { $set: { ...paymentFields, status: 'paid' }, $push: { statusHistory: { status: 'paid', note: 'Paystack payment confirmed' } } },
    { returnDocument: 'after' }
  );
  if (paid) return paid;

  // Order was cancelled/expired before the money arrived: keep the record and flag it for a refund.
  return Order.findOneAndUpdate(
    { _id: order._id },
    {
      $set: paymentFields,
      $push: { statusHistory: { status: order.status, note: 'Payment received for a non-pending order; refund required' } },
    },
    { returnDocument: 'after' }
  );
}

// Cancels unpaid orders older than ttlMinutes and returns their stock to the listings.
async function expireStaleOrders(ttlMinutes) {
  const cutoff = new Date(Date.now() - ttlMinutes * 60 * 1000);
  const stale = await Order.find({ status: 'pending', 'payment.status': { $ne: 'success' }, createdAt: { $lt: cutoff } });
  let expired = 0;
  for (const order of stale) {
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, status: 'pending' },
      { $set: { status: 'cancelled' }, $push: { statusHistory: { status: 'cancelled', note: 'Expired: not paid in time' } } },
      { returnDocument: 'after' }
    );
    if (updated) {
      await releaseStock(updated.items);
      expired += 1;
    }
  }
  return expired;
}

module.exports = { createOrder, changeStatus, applyPayment, expireStaleOrders, TRANSITIONS };
