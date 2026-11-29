const Order = require('../models/Order');
const AppError = require('../utils/AppError');
const orderService = require('../services/orderService');
const { paginate, meta } = require('../utils/pagination');

async function create(req, res) {
  const order = await orderService.createOrder(req.user, req.valid.body);
  res.status(201).json({ success: true, data: order });
}

// Buyers see orders they placed, farmers see orders placed with them, admins see everything.
async function list(req, res) {
  const q = req.valid.query;
  const pg = paginate(q);
  const filter = {};
  if (req.user.role === 'buyer') filter.buyer = req.user._id;
  if (req.user.role === 'farmer') filter.$or = [{ farmer: req.user._id }, { buyer: req.user._id }];
  if (q.status) filter.status = q.status;

  const [items, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip(pg.skip)
      .limit(pg.limit)
      .populate('buyer', 'name email phone')
      .populate('farmer', 'name farmName phone'),
    Order.countDocuments(filter),
  ]);
  res.json({ success: true, data: items, meta: meta(pg, total) });
}

async function loadVisible(req) {
  const order = await Order.findById(req.valid.params.id);
  if (!order) throw new AppError('Order not found', 404);
  const u = req.user;
  if (u.role !== 'admin' && !order.buyer.equals(u._id) && !order.farmer.equals(u._id)) {
    throw new AppError('Order not found', 404);
  }
  return order;
}

async function getOne(req, res) {
  const order = await loadVisible(req);
  await order.populate([
    { path: 'buyer', select: 'name email phone' },
    { path: 'farmer', select: 'name farmName phone' },
  ]);
  res.json({ success: true, data: order });
}

async function updateStatus(req, res) {
  const order = await loadVisible(req);
  const { status, note } = req.valid.body;
  const updated = await orderService.changeStatus(order, req.user, status, note);
  res.json({ success: true, data: updated });
}

module.exports = { create, list, getOne, updateStatus, loadVisible };
