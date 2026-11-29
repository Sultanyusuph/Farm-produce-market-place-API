const Order = require('../models/Order');
const AppError = require('../utils/AppError');
const config = require('../config');
const paystack = require('../services/paystack');
const orderService = require('../services/orderService');
const { toKobo } = require('../utils/money');

async function initialize(req, res) {
  const order = await Order.findById(req.valid.body.orderId).populate('buyer', 'email');
  if (!order || !order.buyer._id.equals(req.user._id)) throw new AppError('Order not found', 404);
  if (order.status !== 'pending') throw new AppError(`Order is ${order.status} and cannot be paid`, 400);

  // A fresh reference per attempt: Paystack rejects re-initializing a used reference.
  const reference = paystack.generateReference(order._id);
  const tx = await paystack.initializeTransaction({
    email: order.buyer.email,
    amount: toKobo(order.totalAmount),
    reference,
    callbackUrl: config.paystack.callbackUrl || undefined,
    metadata: { orderId: order._id.toString(), buyerId: req.user._id.toString() },
  });

  order.payment.reference = tx.reference || reference;
  order.payment.accessCode = tx.access_code;
  order.payment.authorizationUrl = tx.authorization_url;
  order.payment.status = 'pending';
  await order.save();

  res.json({
    success: true,
    data: {
      orderId: order._id,
      reference: order.payment.reference,
      authorizationUrl: tx.authorization_url,
      accessCode: tx.access_code,
      amount: order.totalAmount,
      currency: order.currency,
    },
  });
}

async function verify(req, res) {
  const { reference } = req.valid.params;
  const order = await Order.findOne({ 'payment.reference': reference });
  if (!order) throw new AppError('No order matches this payment reference', 404);
  if (req.user.role !== 'admin' && !order.buyer.equals(req.user._id)) throw new AppError('Order not found', 404);

  const tx = await paystack.verifyTransaction(reference);
  const updated = await orderService.applyPayment(tx);
  res.json({ success: true, data: { paymentStatus: tx.status, order: updated } });
}

// Paystack redirects the buyer here after checkout (?reference=...). No auth: the reference is
// checked against Paystack directly, so the redirect can't be forged into marking an order paid.
async function callback(req, res) {
  const { reference } = req.valid.query;
  const tx = await paystack.verifyTransaction(reference);
  const order = await orderService.applyPayment(tx);
  res.json({
    success: true,
    data: { paymentStatus: tx.status, orderId: order._id, orderStatus: order.status },
  });
}

async function webhook(req, res) {
  const signature = req.headers['x-paystack-signature'];
  if (!paystack.isValidWebhookSignature(req.body, signature)) throw new AppError('Invalid signature', 401);

  const event = JSON.parse(req.body.toString('utf8'));
  if (event.event === 'charge.success' && event.data?.reference) {
    // Re-verify with Paystack rather than trusting the payload's amount alone.
    const tx = await paystack.verifyTransaction(event.data.reference);
    try {
      await orderService.applyPayment(tx);
    } catch (err) {
      // Unknown references or amount mismatches are recorded/ignored; acknowledging stops retries.
      if (!(err instanceof AppError)) throw err;
    }
  }
  res.sendStatus(200);
}

module.exports = { initialize, verify, callback, webhook };
