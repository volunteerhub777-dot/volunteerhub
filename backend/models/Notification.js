'use strict';

/**
 * NOTIFICATION  (collection: notifications)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - Notifications are a high-volume, append-mostly stream per user. They are
 *    NOT embedded in User (unbounded growth, and frequent partial updates such
 *    as mark-as-read would rewrite a huge user document); each one is a small
 *    document that REFERENCES its recipient.
 *  - `link` is a relative URL so the frontend can deep-link without joins.
 *  - Compound index { user, isRead, createdAt:-1 } serves both "latest
 *    notifications" and "unread count" with one index.
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const notificationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    type: { type: String, enum: ['application_status', 'event_reminder', 'announcement', 'system'], default: 'system' },
    link: { type: String, trim: true, maxlength: 300 },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  { timestamps: true, id: false }
);

notificationSchema.index({ user: 1, isRead: 1, createdAt: -1 });

const toJSON = { virtuals: true, versionKey: false };
notificationSchema.set('toJSON', toJSON);
notificationSchema.set('toObject', toJSON);

module.exports = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
