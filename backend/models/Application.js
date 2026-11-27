'use strict';

/**
 * APPLICATION  (collection: applications)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - This is the classic MANY-TO-MANY resolution between Volunteer (User) and
 *    Opportunity: a volunteer applies to many opportunities, an opportunity has
 *    many applicants. Instead of two ever-growing id arrays (one in each
 *    parent) we model the relationship as its own collection, because the
 *    relationship carries data of its own (message, status, history, dates).
 *  - UNIQUE compound index { volunteer, opportunity }: the database itself
 *    prevents duplicate applications, even under concurrent requests. The app
 *    also checks first to return a friendly 409, but the index is the guarantee.
 *  - `organization` is DENORMALISED (copied from the opportunity). It lets
 *    organizations list/count their applications with one indexed query and no
 *    join through opportunities. It never changes after creation.
 *  - `statusHistory` is EMBEDDED: a small, strictly bounded, append-only audit
 *    trail that is only ever read together with the application.
 *  - `reminderSent` is state for the hourly reminder job (idempotency flag).
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const STATUSES = ['pending', 'accepted', 'rejected', 'cancelled'];

const historySchema = new Schema(
  {
    status: { type: String, enum: STATUSES, required: true },
    changedAt: { type: Date, default: Date.now },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    note: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

const applicationSchema = new Schema(
  {
    volunteer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    opportunity: { type: Schema.Types.ObjectId, ref: 'Opportunity', required: true },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    message: { type: String, trim: true, maxlength: 1000 },
    status: { type: String, enum: STATUSES, default: 'pending' },
    statusHistory: { type: [historySchema], default: [] },
    appliedAt: { type: Date, default: Date.now },
    decidedAt: { type: Date },
    reminderSent: { type: Boolean, default: false },
  },
  { timestamps: true, id: false }
);

applicationSchema.index({ volunteer: 1, opportunity: 1 }, { unique: true });
applicationSchema.index({ opportunity: 1, status: 1 });
applicationSchema.index({ organization: 1, status: 1, createdAt: -1 });
applicationSchema.index({ volunteer: 1, status: 1 });

const toJSON = { virtuals: true, versionKey: false };
applicationSchema.set('toJSON', toJSON);
applicationSchema.set('toObject', toJSON);

const Application = mongoose.models.Application || mongoose.model('Application', applicationSchema);
Application.STATUSES = STATUSES;
module.exports = Application;
