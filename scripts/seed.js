/* Seeds demo users, listings and ~12 weeks of price history. Wipes existing data first. */
const config = require('../src/config');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Product = require('../src/models/Product');
const PriceHistory = require('../src/models/PriceHistory');
const Order = require('../src/models/Order');

const PASSWORD = 'password123';
const WEEKS = 12;

const listings = [
  { farmer: 0, name: 'Yellow Maize', category: 'grains', unit: 'bag', price: 52000, qty: 80, state: 'Kaduna', lga: 'Zaria' },
  { farmer: 1, name: 'Yellow Maize', category: 'grains', unit: 'bag', price: 49500, qty: 40, state: 'Niger', lga: 'Bida' },
  { farmer: 0, name: 'Local Rice', category: 'grains', unit: 'bag', price: 78000, qty: 30, state: 'Kaduna', lga: 'Zaria' },
  { farmer: 1, name: 'Puna Yam', category: 'tubers', unit: 'tuber', price: 2800, qty: 600, state: 'Benue', lga: 'Makurdi' },
  { farmer: 1, name: 'Cassava', category: 'tubers', unit: 'bag', price: 21000, qty: 50, state: 'Benue', lga: 'Gboko' },
  { farmer: 0, name: 'Fresh Tomatoes', category: 'vegetables', unit: 'basket', price: 24000, qty: 25, state: 'Kano', lga: 'Kura', organic: true },
  { farmer: 0, name: 'Red Onions', category: 'vegetables', unit: 'bag', price: 65000, qty: 15, state: 'Kano', lga: 'Kura' },
  { farmer: 1, name: 'Brown Beans', category: 'legumes', unit: 'bag', price: 95000, qty: 20, state: 'Niger', lga: 'Bida' },
  { farmer: 0, name: 'Plantain', category: 'fruits', unit: 'bunch', price: 6500, qty: 120, state: 'Ogun', lga: 'Ijebu-Ode' },
  { farmer: 1, name: 'Catfish', category: 'fish', unit: 'kg', price: 3800, qty: 200, state: 'Ogun', lga: 'Abeokuta' },
];

// Deterministic pseudo-random walk so repeated seeds give the same chart.
function walk(finalPrice, steps, seed) {
  let x = seed;
  const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const prices = [finalPrice];
  for (let i = 1; i < steps; i++) {
    const drift = 0.985 + rand() * 0.02; // prices trend upward over time, so walk backwards slightly down
    prices.unshift(Math.round((prices[0] * drift) / 50) * 50);
  }
  return prices;
}

async function main() {
  if (config.env === 'production') throw new Error('Refusing to seed a production database');
  await connectDB(config.mongoUri);
  await Promise.all([User.deleteMany({}), Product.deleteMany({}), PriceHistory.deleteMany({}), Order.deleteMany({})]);

  await User.create({ name: 'Admin', email: 'admin@farmmarket.test', password: PASSWORD, role: 'admin' });
  const farmers = await User.create([
    { name: 'Musa Ibrahim', email: 'musa@farmmarket.test', password: PASSWORD, role: 'farmer', farmName: 'Zaria Fields', phone: '08030000001', location: { state: 'Kaduna', lga: 'Zaria' } },
    { name: 'Ngozi Okafor', email: 'ngozi@farmmarket.test', password: PASSWORD, role: 'farmer', farmName: 'Benue Harvest Co-op', phone: '08030000002', location: { state: 'Benue', lga: 'Makurdi' } },
  ]);
  await User.create([
    { name: 'Tunde Bakare', email: 'tunde@farmmarket.test', password: PASSWORD, role: 'buyer', location: { state: 'Lagos', lga: 'Ikeja' } },
    { name: 'Amaka Eze', email: 'amaka@farmmarket.test', password: PASSWORD, role: 'buyer', location: { state: 'Lagos', lga: 'Lekki' } },
  ]);

  const now = Date.now();
  const week = 7 * 24 * 3600 * 1000;
  for (const [i, l] of listings.entries()) {
    const farmer = farmers[l.farmer];
    const product = await Product.create({
      farmer: farmer._id,
      name: l.name,
      category: l.category,
      unit: l.unit,
      pricePerUnit: l.price,
      quantityAvailable: l.qty,
      description: `${l.name} from ${farmer.farmName}, ${l.state}`,
      location: { state: l.state, lga: l.lga },
      isOrganic: Boolean(l.organic),
      harvestDate: new Date(now - 14 * 24 * 3600 * 1000),
    });

    const prices = walk(l.price, WEEKS, i + 7);
    await PriceHistory.insertMany(
      prices.map((price, w) => ({
        product: product._id,
        farmer: farmer._id,
        produceKey: product.produceKey,
        category: product.category,
        unit: product.unit,
        state: l.state,
        price,
        previousPrice: w ? prices[w - 1] : null,
        recordedAt: new Date(now - (WEEKS - 1 - w) * week),
      }))
    );
  }

  console.log(`Seeded ${listings.length} listings with ${WEEKS} weeks of price history.`);
  console.log(`Log in with any of these (password: ${PASSWORD}):`);
  console.log('  admin@farmmarket.test   (admin)');
  console.log('  musa@farmmarket.test    (farmer)   ngozi@farmmarket.test (farmer)');
  console.log('  tunde@farmmarket.test   (buyer)    amaka@farmmarket.test (buyer)');
  await disconnectDB();
}

main().catch(async (err) => {
  console.error(err);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
