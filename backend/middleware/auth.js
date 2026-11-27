'use strict';

const { supabase, isAuthConfigured } = require('../config/supabase');
const { User } = require('../models');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

/**
 * In-memory cache of verified access tokens (token -> { authUser, expiresAt }).
 * Saves one network round trip to Supabase per request. Entries live at most 60s
 * and never beyond the token's own `exp`. The cache is bounded (oldest evicted).
 */
const CACHE_TTL_MS = 60 * 1000;
const CACHE_MAX = 500;
const tokenCache = new Map();

function jwtExpMs(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function cacheGet(token) {
  const hit = tokenCache.get(token);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    tokenCache.delete(token);
    return null;
  }
  return hit.authUser;
}

function cacheSet(token, authUser) {
  const exp = jwtExpMs(token);
  const expiresAt = Math.min(Date.now() + CACHE_TTL_MS, exp || Infinity);
  if (expiresAt <= Date.now()) return;
  if (tokenCache.size >= CACHE_MAX) {
    // Maps iterate in insertion order -> first key is the oldest entry.
    tokenCache.delete(tokenCache.keys().next().value);
  }
  tokenCache.set(token, { authUser, expiresAt });
}

function bearerToken(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  return /^bearer$/i.test(scheme) && token ? token.trim() : null;
}

/** Verifies the token with Supabase and returns the auth user (throws ApiError). */
async function verifyToken(token) {
  const cached = cacheGet(token);
  if (cached) return cached;

  let result;
  try {
    result = await supabase.auth.getUser(token);
  } catch (err) {
    throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Authentication service is unavailable. Please try again.');
  }
  const { data, error } = result;
  if (error || !data?.user) {
    const msg = String(error?.message || '');
    const status = error?.status;
    if (status >= 500 || error?.name === 'AuthRetryableFetchError') {
      throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Authentication service is unavailable. Please try again.');
    }
    if (/expired/i.test(msg)) throw ApiError.unauthorized('Your session has expired. Please sign in again.', 'TOKEN_EXPIRED');
    throw ApiError.unauthorized('Invalid or missing authentication token.');
  }
  const authUser = data.user;
  if (!authUser.email_confirmed_at && !authUser.confirmed_at) {
    throw ApiError.forbidden('Please verify your email address before continuing.', 'EMAIL_NOT_VERIFIED');
  }
  cacheSet(token, authUser);
  return authUser;
}

/** Requires a valid Supabase session; sets req.authUser and req.user (Mongo profile or null). */
const authenticate = asyncHandler(async (req, res, next) => {
  if (!isAuthConfigured) {
    throw new ApiError(503, 'AUTH_NOT_CONFIGURED', 'Authentication is not configured on the server (missing Supabase keys).');
  }
  const token = bearerToken(req);
  if (!token) throw ApiError.unauthorized('Authentication required.');
  req.authUser = await verifyToken(token);
  req.user = await User.findOne({ supabaseId: req.authUser.id });
  next();
});

/** Like authenticate but never fails: anonymous requests simply have no req.user. */
const optionalAuth = asyncHandler(async (req, res, next) => {
  try {
    const token = isAuthConfigured ? bearerToken(req) : null;
    if (token) {
      req.authUser = await verifyToken(token);
      req.user = await User.findOne({ supabaseId: req.authUser.id });
    }
  } catch {
    req.authUser = undefined;
    req.user = undefined;
  }
  next();
});

/** Requires an existing, active MongoDB profile. */
const requireProfile = (req, res, next) => {
  if (!req.user) {
    return next(ApiError.notFound('Profile not found. Call POST /api/auth/sync first.', 'PROFILE_NOT_FOUND'));
  }
  if (req.user.status === 'suspended') {
    return next(ApiError.forbidden('Your account has been suspended.', 'ACCOUNT_SUSPENDED'));
  }
  next();
};

/** Role guard (use after authenticate + requireProfile). */
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(ApiError.forbidden('You do not have permission to access this resource.'));
  }
  next();
};

/** authenticate + requireProfile in one array, for route definitions. */
const protect = [authenticate, requireProfile];

module.exports = { authenticate, optionalAuth, requireProfile, requireRole, protect, _tokenCache: tokenCache };
