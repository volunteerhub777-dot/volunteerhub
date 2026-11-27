'use strict';

/**
 * Replacement for express-mongo-sanitize (incompatible with Express 5).
 * Removes keys that start with `$` or contain `.` from req.body (recursively,
 * in place) so request data can never smuggle Mongo operators or dotted paths.
 *
 * req.query is NOT mutated: in Express 5 it is a read-only getter, and the
 * default "simple" query parser only produces flat string / string[] values.
 * Controllers read query values through the `str()` helper, which accepts
 * strings only. `mongoose.set('sanitizeFilter', true)` is the second layer.
 */
function strip(value, depth = 0) {
  if (depth > 20 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    value.forEach((v) => strip(v, depth + 1));
    return value;
  }
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.')) {
      delete value[key];
    } else {
      strip(value[key], depth + 1);
    }
  }
  return value;
}

function sanitize(req, res, next) {
  if (req.body && typeof req.body === 'object') strip(req.body);
  next();
}

module.exports = sanitize;
module.exports.strip = strip;
