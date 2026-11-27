'use strict';

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const clean = (v) => (typeof v === 'string' ? v.trim() : '');
// Values copied verbatim from .env.example are placeholders, not real config.
const isPlaceholder = (v) => !v || /YOUR-PROJECT|_xxx$|^sb_(publishable|secret)_xxx/i.test(v);
const real = (v) => (isPlaceholder(clean(v)) ? '' : clean(v));

const port = parseInt(process.env.PORT, 10) || 4000;

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port,
  mongoUri: clean(process.env.MONGODB_URI) || 'mongodb://127.0.0.1:27017/volunteerhub',
  appUrl: clean(process.env.APP_URL) || `http://localhost:${port}`,
  supabaseUrl: real(process.env.SUPABASE_URL).replace(/\/+$/, ''),
  supabasePublishableKey: real(process.env.SUPABASE_PUBLISHABLE_KEY),
  supabaseSecretKey: real(process.env.SUPABASE_SECRET_KEY),
  seedDemoPassword: clean(process.env.SEED_DEMO_PASSWORD),
  // Number of reverse proxies in front of the app (0 when run directly). Needed on a web host so
  // rate limits see each visitor's own IP instead of the proxy's.
  trustProxy: /^\d+$/.test(clean(process.env.TRUST_PROXY))
    ? Number(clean(process.env.TRUST_PROXY))
    : process.env.NODE_ENV === 'production' ? 1 : 0,
  // Rate limits per 15 min window (overridable so the HTTP integration test can issue hundreds of requests).
  rateLimitApi: parseInt(process.env.RATE_LIMIT_API, 10) || 1000,
  rateLimitAuth: parseInt(process.env.RATE_LIMIT_AUTH, 10) || 30,
  rateLimitContact: parseInt(process.env.RATE_LIMIT_CONTACT, 10) || 5,
};
