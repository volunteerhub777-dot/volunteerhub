'use strict';

const mongoose = require('mongoose');

const isValidId = (v) => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v) && mongoose.isValidObjectId(v);
const toId = (v) => new mongoose.Types.ObjectId(String(v));
const sameId = (a, b) => a != null && b != null && String(a._id || a) === String(b._id || b);

/** Escape user text for use inside a RegExp. */
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Only strings count as query values (Express may give arrays/objects). */
const str = (v) => {
  if (Array.isArray(v)) v = v[0];
  return typeof v === 'string' ? v.trim() : '';
};

/** Lowercase, trim, de-duplicate and cap a list of tags. */
const normalizeTags = (arr, max, maxLen = 40) => {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const raw of arr) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim().toLowerCase().slice(0, maxLen);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= max) break;
  }
  return out;
};

/** Copies only whitelisted keys that are present (not undefined). */
const pick = (obj, keys) => {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
};

/** Wraps a server-built filter fragment so `sanitizeFilter` leaves $-operators alone. */
const T = (obj) => mongoose.trusted(obj);

module.exports = { isValidId, toId, sameId, escapeRegex, str, normalizeTags, pick, T };
