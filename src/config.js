require('dotenv').config({ quiet: true });

const config = {
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
};

if (!config.databaseUrl) throw new Error('DATABASE_URL is not set');
if (!config.jwtSecret) throw new Error('JWT_SECRET is not set');

module.exports = config;
