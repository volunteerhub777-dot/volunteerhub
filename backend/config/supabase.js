'use strict';

const { createClient } = require('@supabase/supabase-js');
const env = require('./env');

/**
 * Server-side Supabase client. It is used ONLY for authentication:
 *  - auth.getUser(token)           -> verify access tokens (middleware/auth.js)
 *  - auth.admin.* (secret key)     -> delete users / seed demo accounts
 * All application data lives in MongoDB.
 */
const apiKey = env.supabaseSecretKey || env.supabasePublishableKey;
const isAuthConfigured = Boolean(env.supabaseUrl && apiKey);
const hasAdminApi = Boolean(env.supabaseUrl && env.supabaseSecretKey);

const supabase = isAuthConfigured
  ? createClient(env.supabaseUrl, apiKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

if (!isAuthConfigured) {
  console.warn('[auth] Supabase is NOT configured (SUPABASE_URL / key missing). Protected routes will return 503 AUTH_NOT_CONFIGURED.');
} else if (!hasAdminApi) {
  console.warn('[auth] SUPABASE_SECRET_KEY missing: tokens can be verified, but auth users cannot be deleted/seeded.');
}

module.exports = { supabase, isAuthConfigured, hasAdminApi };
