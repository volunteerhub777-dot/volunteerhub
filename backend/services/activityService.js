'use strict';

const { ActivityLog } = require('../models');

/**
 * Appends an audit entry for the admin activity feed.
 * Like notifications, logging never breaks the main operation.
 *   log(actorId, 'application.created', 'Application', appId, 'Lina applied to ...')
 */
async function log(actor, action, targetType, targetId, summary) {
  try {
    return await ActivityLog.create({
      actor: actor && (actor._id || actor),
      action,
      targetType,
      targetId: targetId && (targetId._id || targetId),
      summary,
    });
  } catch (err) {
    console.error('[activity] failed:', err.message);
    return null;
  }
}

module.exports = { log };
