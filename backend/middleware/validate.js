'use strict';

const { validationResult } = require('express-validator');
const ApiError = require('../utils/ApiError');
const { isValidId } = require('../utils/helpers');

/** Turns express-validator results into 400 VALIDATION_ERROR with `details`. */
function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const seen = new Set();
  const details = [];
  for (const e of result.array()) {
    const field = e.path || e.param || 'body';
    if (seen.has(field)) continue; // first message per field is enough
    seen.add(field);
    details.push({ field, message: e.msg });
  }
  next(new ApiError(400, 'VALIDATION_ERROR', details[0] ? `${details[0].field}: ${details[0].message}` : 'Validation failed', details));
}

/** router.param handler: malformed ObjectIds are a 404, not a 500. */
function objectIdParam(req, res, next, value) {
  if (!isValidId(value)) return next(ApiError.notFound('Resource not found'));
  next();
}

module.exports = validate;
module.exports.validate = validate;
module.exports.objectIdParam = objectIdParam;
