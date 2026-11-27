'use strict';

/**
 * OPPORTUNITY  (collection: opportunities)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - REFERENCES: `category`, `organization`, `createdBy`. An organization has
 *    many opportunities (unbounded 1:N) and each opportunity is searched,
 *    paginated and edited independently -> it must be its own collection with
 *    an indexed foreign key (`organization`), not an array inside Organization.
 *  - EMBEDDED: `location` ({type,address,city,country}) - a value object that is
 *    always read with the opportunity and is filtered on (`location.city`).
 *  - Applications are NOT embedded: they grow without bound, are queried from
 *    three directions (volunteer, organization, opportunity) and need a unique
 *    constraint -> separate collection.
 *  - `acceptedCount` is DENORMALISED and only changed with atomic `$inc`
 *    guarded by a capacity condition (see services/applicationService.js).
 *    That makes "is it full?" an O(1) check and removes the classic
 *    check-then-write race when two organizers accept volunteers at once.
 *  - `requirements` is a short checklist of plain strings ("Bring gloves") shown on the
 *    details page: a small bounded list that is only ever read with its opportunity,
 *    so it is EMBEDDED as an array (max 10 items, each <= 120 chars).
 *  - VIRTUALS (`spotsLeft`, `isFull`, `isAcceptingApplications`) are derived and
 *    therefore never stored - no risk of them drifting out of sync.
 *  - INDEXES: a weighted TEXT index for keyword search (title, description,
 *    skills); compound {status,startDate} for the default listing query
 *    (open + upcoming, soonest first); {category} and {location.city} filters.
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const opportunitySchema = new Schema(
  {
    title: { type: String, required: true, trim: true, minlength: 5, maxlength: 120 },
    description: { type: String, required: true, trim: true, minlength: 20, maxlength: 5000 },
    category: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    organization: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    location: {
      type: { type: String, enum: ['onsite', 'remote'], default: 'onsite' },
      address: { type: String, trim: true, maxlength: 200 },
      city: { type: String, trim: true, maxlength: 80 },
      country: { type: String, trim: true, maxlength: 80 },
    },
    startDate: { type: Date, required: true },
    endDate: {
      type: Date,
      required: true,
      validate: {
        validator(value) {
          return !this.startDate || !value || value >= this.startDate;
        },
        message: 'endDate must be on or after startDate',
      },
    },
    durationHours: { type: Number, min: 0.5, max: 24 },
    applicationDeadline: {
      type: Date,
      validate: {
        validator(value) {
          return !value || !this.startDate || value <= this.startDate;
        },
        message: 'applicationDeadline must be on or before startDate',
      },
    },
    requiredSkills: {
      type: [String],
      default: [],
      set: (arr) =>
        Array.isArray(arr)
          ? [...new Set(arr.filter((s) => typeof s === 'string').map((s) => s.trim().toLowerCase()).filter(Boolean))]
          : [],
      validate: [(arr) => arr.length <= 15, 'A maximum of 15 skills is allowed'],
    },
    requirements: {
      type: [String],
      default: [],
      set: (arr) =>
        Array.isArray(arr)
          ? arr.filter((s) => typeof s === 'string').map((s) => s.trim()).filter(Boolean)
          : [],
      validate: [
        { validator: (arr) => arr.length <= 10, message: 'A maximum of 10 requirements is allowed' },
        { validator: (arr) => arr.every((s) => s.length <= 120), message: 'Each requirement must be at most 120 characters' },
      ],
    },
    volunteersNeeded: {
      type: Number,
      required: true,
      min: 1,
      max: 1000,
      validate: { validator: Number.isInteger, message: 'volunteersNeeded must be an integer' },
    },
    acceptedCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['draft', 'open', 'closed', 'completed', 'cancelled'], default: 'open' },
    isFeatured: { type: Boolean, default: false },
    imageUrl: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, id: false }
);

opportunitySchema.virtual('spotsLeft').get(function () {
  return Math.max(0, (this.volunteersNeeded || 0) - (this.acceptedCount || 0));
});

opportunitySchema.virtual('isFull').get(function () {
  return (this.acceptedCount || 0) >= (this.volunteersNeeded || 0);
});

opportunitySchema.virtual('isAcceptingApplications').get(function () {
  const cutoff = this.applicationDeadline || this.startDate;
  return this.status === 'open' && !this.isFull && !!cutoff && Date.now() < new Date(cutoff).getTime();
});

opportunitySchema.index(
  { title: 'text', description: 'text', requiredSkills: 'text' },
  { weights: { title: 10, requiredSkills: 5, description: 1 }, name: 'opportunity_text' }
);
opportunitySchema.index({ status: 1, startDate: 1 });
opportunitySchema.index({ category: 1 });
opportunitySchema.index({ 'location.city': 1 });

const toJSON = { virtuals: true, versionKey: false };
opportunitySchema.set('toJSON', toJSON);
opportunitySchema.set('toObject', toJSON);

module.exports = mongoose.models.Opportunity || mongoose.model('Opportunity', opportunitySchema);
