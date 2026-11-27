'use strict';

function firstString(v) {
  if (Array.isArray(v)) v = v[0];
  return typeof v === 'string' ? v : undefined;
}

/**
 * Reads `page` and `limit` from the query string.
 * Defaults: page 1, limit 12, limit capped at `maxLimit` (50 by spec).
 */
function getPagination(req, { defaultLimit = 12, maxLimit = 50 } = {}) {
  let page = parseInt(firstString(req.query.page), 10);
  let limit = parseInt(firstString(req.query.limit), 10);
  if (!Number.isFinite(page) || page < 1) page = 1;
  if (!Number.isFinite(limit) || limit < 1) limit = defaultLimit;
  if (limit > maxLimit) limit = maxLimit;
  return { page, limit, skip: (page - 1) * limit };
}

/** Standard list payload: `{ items, page, limit, total, totalPages }`. */
function paginated(items, total, page, limit) {
  return { items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

/** Wraps an in-memory array in the same list shape (single page). */
function listOf(items) {
  return { items, page: 1, limit: items.length || 1, total: items.length, totalPages: 1 };
}

module.exports = { getPagination, paginated, listOf, firstString };
