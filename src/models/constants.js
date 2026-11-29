const ROLES = ['farmer', 'buyer', 'admin'];

const CATEGORIES = [
  'grains',
  'tubers',
  'vegetables',
  'fruits',
  'legumes',
  'livestock',
  'poultry',
  'fish',
  'dairy',
  'spices',
  'oil-seeds',
  'other',
];

const UNITS = ['kg', 'tonne', 'bag', 'basket', 'crate', 'bunch', 'tuber', 'litre', 'piece', 'dozen'];

const ORDER_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled'];

module.exports = { ROLES, CATEGORIES, UNITS, ORDER_STATUSES };
