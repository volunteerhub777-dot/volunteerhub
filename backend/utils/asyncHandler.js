'use strict';

/**
 * Express 5 already forwards rejected promises from async handlers to the
 * error middleware. We still wrap handlers so the behaviour is explicit and
 * also works for plain (non-async) functions that throw.
 */
module.exports = (fn) => (req, res, next) => {
  try {
    Promise.resolve(fn(req, res, next)).catch(next);
  } catch (err) {
    next(err);
  }
};
