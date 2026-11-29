const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const priceService = require('../services/priceService');
const { SORTS } = require('../validators/product');
const { paginate, meta } = require('../utils/pagination');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildFilter(q) {
  const filter = { isActive: true };
  if (q.q) filter.$text = { $search: q.q };
  if (q.category) filter.category = q.category;
  if (q.unit) filter.unit = q.unit;
  if (q.farmer) filter.farmer = q.farmer;
  if (q.state) filter['location.state'] = new RegExp(`^${escapeRegex(q.state)}$`, 'i');
  if (q.lga) filter['location.lga'] = new RegExp(`^${escapeRegex(q.lga)}$`, 'i');
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    filter.pricePerUnit = {};
    if (q.minPrice !== undefined) filter.pricePerUnit.$gte = q.minPrice;
    if (q.maxPrice !== undefined) filter.pricePerUnit.$lte = q.maxPrice;
  }
  if (q.inStock === true) filter.quantityAvailable = { $gt: 0 };
  if (q.inStock === false) filter.quantityAvailable = 0;
  if (q.organic !== undefined) filter.isOrganic = q.organic;
  if (q.harvestedAfter) filter.harvestDate = { $gte: q.harvestedAfter };
  return filter;
}

async function list(req, res) {
  const q = req.valid.query;
  const pg = paginate(q);
  const filter = buildFilter(q);

  let sort = SORTS[q.sort || (q.q ? 'relevance' : 'newest')];
  let projection;
  if (!sort) {
    // Relevance only makes sense with a text search; fall back to newest otherwise.
    if (q.q) {
      projection = { score: { $meta: 'textScore' } };
      sort = { score: { $meta: 'textScore' }, createdAt: -1 };
    } else {
      sort = SORTS.newest;
    }
  }

  const [items, total] = await Promise.all([
    Product.find(filter, projection)
      .sort({ ...sort, _id: 1 })
      .skip(pg.skip)
      .limit(pg.limit)
      .populate('farmer', 'name farmName location'),
    Product.countDocuments(filter),
  ]);

  res.json({ success: true, data: items, meta: meta(pg, total) });
}

async function getOne(req, res) {
  const product = await Product.findById(req.valid.params.id).populate('farmer', 'name farmName location phone');
  if (!product) throw new AppError('Product not found', 404);
  // Inactive listings are visible only to their owner and admins.
  if (!product.isActive && !canManage(req.user, product)) throw new AppError('Product not found', 404);
  res.json({ success: true, data: product });
}

async function create(req, res) {
  const data = { ...req.valid.body, farmer: req.user._id };
  if (!data.location && req.user.location?.state) {
    data.location = { state: req.user.location.state, lga: req.user.location.lga };
  }
  const product = await Product.create(data);
  await priceService.recordPrice(product);
  res.status(201).json({ success: true, data: product });
}

function canManage(user, product) {
  if (!user) return false;
  const farmerId = product.farmer._id || product.farmer;
  return user.role === 'admin' || farmerId.equals(user._id);
}

async function loadOwned(req) {
  const product = await Product.findById(req.valid.params.id);
  if (!product) throw new AppError('Product not found', 404);
  if (!canManage(req.user, product)) throw new AppError('You can only manage your own listings', 403);
  return product;
}

async function update(req, res) {
  const product = await loadOwned(req);
  const previousPrice = product.pricePerUnit;
  const trackedBefore = [product.name, product.unit, product.category].join('|');

  Object.assign(product, req.valid.body);
  await product.save();

  const trackedAfter = [product.name, product.unit, product.category].join('|');
  if (product.pricePerUnit !== previousPrice || trackedAfter !== trackedBefore) {
    await priceService.recordPrice(product, previousPrice);
  }
  res.json({ success: true, data: product });
}

// Soft delete: keeps the listing for past orders and price history.
async function remove(req, res) {
  const product = await loadOwned(req);
  product.isActive = false;
  await product.save();
  res.status(204).end();
}

async function mine(req, res) {
  const pg = paginate(req.query);
  const filter = { farmer: req.user._id };
  const [items, total] = await Promise.all([
    Product.find(filter).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit),
    Product.countDocuments(filter),
  ]);
  res.json({ success: true, data: items, meta: meta(pg, total) });
}

async function priceHistory(req, res) {
  const product = await Product.findById(req.valid.params.id);
  if (!product) throw new AppError('Product not found', 404);
  const data = await priceService.productHistory(product, req.valid.query);
  res.json({ success: true, data });
}

module.exports = { list, getOne, create, update, remove, mine, priceHistory };
