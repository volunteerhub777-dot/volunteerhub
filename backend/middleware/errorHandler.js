'use strict';

const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');

/** Unknown /api route -> JSON 404. */
function apiNotFound(req, res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl.split('?')[0]}`));
}

function send(res, status, code, message, details) {
  const error = { code, message };
  if (details && details.length) error.details = details;
  return res.status(status).json({ success: false, error });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof ApiError) return send(res, err.status, err.code, err.message, err.details);

  // Body-parser problems
  if (err.type === 'entity.too.large') return send(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err)) {
    return send(res, 400, 'VALIDATION_ERROR', 'Malformed JSON in request body');
  }

  // Mongoose schema validation
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return send(res, 400, 'VALIDATION_ERROR', details[0] ? `${details[0].field}: ${details[0].message}` : 'Validation failed', details);
  }
  // Bad ObjectId / cast failures
  if (err instanceof mongoose.Error.CastError) {
    return err.path === '_id'
      ? send(res, 404, 'NOT_FOUND', 'Resource not found')
      : send(res, 400, 'VALIDATION_ERROR', `Invalid value for ${err.path}`, [{ field: err.path, message: 'Invalid value' }]);
  }
  // Duplicate key (unique index)
  if (err && (err.code === 11000 || err.code === 11001)) {
    const keys = Object.keys(err.keyPattern || err.keyValue || {});
    if (keys.includes('volunteer') && keys.includes('opportunity')) {
      return send(res, 409, 'DUPLICATE_APPLICATION', 'You have already applied to this opportunity');
    }
    return send(res, 409, 'CONFLICT', keys.length ? `A record with this ${keys.join(', ')} already exists` : 'Duplicate record');
  }
  // sanitizeFilter rejections
  if (err && /not allowed with sanitizeFilter/.test(err.message || '')) {
    return send(res, 400, 'VALIDATION_ERROR', 'Invalid query');
  }

  console.error('[error]', req.method, req.originalUrl, '\n', err);
  const message = env.isProd ? 'Something went wrong on our side' : err.message || 'Server error';
  return send(res, 500, 'SERVER_ERROR', message);
}

module.exports = { errorHandler, apiNotFound };
