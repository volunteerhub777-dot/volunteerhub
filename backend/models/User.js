'use strict';

/**
 * USER  (collection: users)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - Authentication (passwords, e-mail verification, sessions) lives entirely in
 *    Supabase. MongoDB only stores the *profile*, linked through `supabaseId`
 *    (a unique, indexed lookup key used by every authenticated request).
 *  - `location` is EMBEDDED ({ city, country }): it is always read together with
 *    the user, has no identity of its own and is never queried on its own
 *    -> embedding avoids a join and keeps the document self-contained.
 *  - `skills` / `interests` are small bounded arrays of strings, embedded for the
 *    same reason (one read gets the whole profile; max 20 items keeps it bounded).
 *  - `organization` is a REFERENCE (ObjectId) to Organization: an organization
 *    is a separate entity with its own lifecycle (verification, many
 *    opportunities) and is shared/queried independently, so it must not be
 *    duplicated inside the user.
 *  - `totalHours` is a DENORMALISED cache. The source of truth is the
 *    VolunteerHours collection; the cache is recomputed by aggregation whenever
 *    hours change (services/hoursService.js). Trade-off: a little redundancy in
 *    exchange for O(1) reads on dashboards and leaderboards.
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const tagList = (max) => ({
  type: [String],
  default: [],
  set: (arr) =>
    Array.isArray(arr)
      ? [...new Set(arr.filter((s) => typeof s === 'string').map((s) => s.trim().toLowerCase()).filter(Boolean))]
      : [],
  validate: [(arr) => arr.length <= max, `A maximum of ${max} items is allowed`],
});

const userSchema = new Schema(
  {
    supabaseId: { type: String, required: true, unique: true, index: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    role: { type: String, enum: ['volunteer', 'organization', 'admin'], default: 'volunteer', index: true },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    phone: { type: String, trim: true, maxlength: 30 },
    bio: { type: String, trim: true, maxlength: 600 },
    location: {
      city: { type: String, trim: true, maxlength: 80 },
      country: { type: String, trim: true, maxlength: 80 },
    },
    skills: tagList(20),
    interests: tagList(20),
    availability: { type: String, enum: ['weekdays', 'weekends', 'evenings', 'flexible'] },
    avatarUrl: { type: String, trim: true, maxlength: 500 },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization' },
    totalHours: { type: Number, default: 0, min: 0 },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, id: false }
);

userSchema.index({ fullName: 1 });
userSchema.index({ createdAt: -1 });

const toJSON = { virtuals: true, versionKey: false };
userSchema.set('toJSON', toJSON);
userSchema.set('toObject', toJSON);

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
