'use strict';

const mongoose = require('mongoose');
const env = require('../config/env');
const { isAuthConfigured } = require('../config/supabase');
const { ok } = require('../utils/response');

/** GET /api/config - only PUBLIC values; the secret key never leaves the server. */
exports.getConfig = (req, res) =>
  ok(res, {
    supabaseUrl: env.supabaseUrl,
    supabasePublishableKey: env.supabasePublishableKey,
    appUrl: env.appUrl,
    authConfigured: Boolean(isAuthConfigured && env.supabaseUrl && env.supabasePublishableKey),
  });

/** GET /api/health */
exports.health = (req, res) =>
  ok(res, {
    status: 'ok',
    uptime: Math.round(process.uptime()),
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  });
