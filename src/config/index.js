require('dotenv').config({ quiet: true });

const env = process.env.NODE_ENV || 'development';

const config = {
  env,
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/farm_marketplace',
  jwt: {
    secret: process.env.JWT_SECRET || (env === 'production' ? undefined : 'dev-only-insecure-secret'),
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
  paystack: {
    secretKey: process.env.PAYSTACK_SECRET_KEY || '',
    baseUrl: process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co',
    callbackUrl: process.env.PAYSTACK_CALLBACK_URL || '',
  },
  corsOrigin: process.env.CORS_ORIGIN || '*',
};

if (!config.jwt.secret) {
  throw new Error('JWT_SECRET must be set in production');
}

module.exports = config;
