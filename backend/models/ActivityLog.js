'use strict';

/**
 * ACTIVITY LOG  (collection: activitylogs)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - Append-only audit trail for admin monitoring (who did what, when).
 *  - POLYMORPHIC reference: (`targetType`, `targetId`) can point at a document
 *    in any collection, so no `ref` is declared; `summary` is a human-readable
 *    sentence captured at write time, so log entries stay meaningful even after
 *    the target document is deleted.
 *  - Only `createdAt` is kept (logs are never updated); an index on createdAt
 *    descending serves the admin "latest activity" feed.
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const activityLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    action: { type: String, required: true, trim: true, maxlength: 80 },
    targetType: { type: String, trim: true, maxlength: 40 },
    targetId: { type: Schema.Types.ObjectId },
    summary: { type: String, trim: true, maxlength: 400 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, id: false }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ action: 1, createdAt: -1 });

const toJSON = { virtuals: true, versionKey: false };
activityLogSchema.set('toJSON', toJSON);
activityLogSchema.set('toObject', toJSON);

module.exports = mongoose.models.ActivityLog || mongoose.model('ActivityLog', activityLogSchema);
