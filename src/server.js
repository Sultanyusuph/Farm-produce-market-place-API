const config = require('./config');
const createApp = require('./app');
const { connectDB, disconnectDB } = require('./config/db');
const { expireStaleOrders } = require('./services/orderService');

const ORDER_TTL_MINUTES = Number(process.env.PENDING_ORDER_TTL_MINUTES) || 60;

async function main() {
  await connectDB(config.mongoUri);
  console.log('MongoDB connected');

  const server = createApp().listen(config.port, () => {
    console.log(`Farm Produce Marketplace API listening on port ${config.port} (${config.env})`);
  });

  // Return stock held by unpaid orders.
  const sweeper = setInterval(() => {
    expireStaleOrders(ORDER_TTL_MINUTES)
      .then((n) => n && console.log(`Expired ${n} unpaid order(s)`))
      .catch((err) => console.error('Order expiry failed:', err.message));
  }, 5 * 60 * 1000);
  sweeper.unref();

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down`);
    clearInterval(sweeper);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
