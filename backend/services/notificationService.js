'use strict';

const { Notification } = require('../models');

/**
 * Creates one in-app notification. Notifications are a side effect: a failure
 * here must never break the business operation that triggered it, so errors are
 * logged and swallowed.
 */
async function notify(userId, { title, message, type = 'system', link } = {}) {
  if (!userId || !message) return null;
  try {
    return await Notification.create({ user: userId, title, message, type, link });
  } catch (err) {
    console.error('[notify] failed:', err.message);
    return null;
  }
}

/** Sends the same notification to many users with a single insert. Returns the count created. */
async function notifyMany(userIds, { title, message, type = 'system', link } = {}) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  if (!ids.length || !message) return 0;
  try {
    const docs = await Notification.insertMany(
      ids.map((user) => ({ user, title, message, type, link })),
      { ordered: false }
    );
    return docs.length;
  } catch (err) {
    console.error('[notifyMany] failed:', err.message);
    return 0;
  }
}

module.exports = { notify, notifyMany };
