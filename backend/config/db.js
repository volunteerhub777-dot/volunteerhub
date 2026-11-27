'use strict';

const mongoose = require('mongoose');
const env = require('./env');

// Defence in depth against NoSQL operator injection: any filter value that is
// an object containing `$` keys is rewritten to `$eq` unless the server marked
// it with mongoose.trusted() (see utils/helpers.js -> T()).
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);

async function connectDB(uri = env.mongoUri) {
  mongoose.connection.on('error', (err) => console.error('[mongo] connection error:', err.message));
  mongoose.connection.on('disconnected', () => console.warn('[mongo] disconnected'));
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log(`[mongo] connected to ${mongoose.connection.host}/${mongoose.connection.name}`);
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
