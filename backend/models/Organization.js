'use strict';

/**
 * ORGANIZATION  (collection: organizations)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - 1:1 relationship with the owning User (`owner`, unique index). The owner
 *    reference lives here AND User.organization points back: both directions
 *    are needed (auth middleware starts from the user; public pages start from
 *    the organization).
 *  - `contact` and `location` are EMBEDDED sub-documents: value objects with no
 *    identity, always loaded with the organization.
 *  - `focusAreas` is an array of REFERENCES to Category: categories are shared,
 *    admin-managed reference data (renaming a category must reflect everywhere),
 *    so we store ids and populate on demand instead of copying names.
 *  - Opportunities are NOT embedded here: an organization can publish an
 *    unbounded number of them (16 MB document limit) and they are queried and
 *    filtered on their own -> the Opportunity holds a reference back.
 *  - `verificationStatus` is a moderation flag managed by admins.
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const organizationSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 2000 },
    mission: { type: String, trim: true, maxlength: 300 },
    logoUrl: { type: String, trim: true, maxlength: 500 },
    website: { type: String, trim: true, maxlength: 300 },
    focusAreas: [{ type: Schema.Types.ObjectId, ref: 'Category' }],
    contact: {
      email: { type: String, trim: true, lowercase: true, maxlength: 254 },
      phone: { type: String, trim: true, maxlength: 30 },
      website: { type: String, trim: true, maxlength: 300 },
    },
    location: {
      address: { type: String, trim: true, maxlength: 200 },
      city: { type: String, trim: true, maxlength: 80 },
      country: { type: String, trim: true, maxlength: 80 },
    },
    verificationStatus: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending', index: true },
  },
  { timestamps: true, id: false }
);

organizationSchema.index({ name: 1 });

const toJSON = { virtuals: true, versionKey: false };
organizationSchema.set('toJSON', toJSON);
organizationSchema.set('toObject', toJSON);

module.exports = mongoose.models.Organization || mongoose.model('Organization', organizationSchema);
