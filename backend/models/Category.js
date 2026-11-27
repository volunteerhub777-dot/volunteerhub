'use strict';

/**
 * CATEGORY  (collection: categories)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - Small, admin-managed REFERENCE data (about 8 documents). Opportunities and
 *    organizations REFERENCE a category by ObjectId instead of copying its name,
 *    so renaming/recolouring a category is a single write and stays consistent.
 *  - `slug` is a stable, URL-friendly key (used in ?category=environment filters)
 *    generated from the name; a unique index guarantees no two categories collide.
 *  - `isActive` allows "soft removal": a category already used by opportunities
 *    cannot be deleted (409) but can be deactivated and hidden from pickers.
 */

const mongoose = require('mongoose');
const slugify = require('../utils/slugify');
const { Schema } = mongoose;

const categorySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, minlength: 2, maxlength: 60 },
    slug: { type: String, unique: true, trim: true, lowercase: true },
    description: { type: String, trim: true, maxlength: 300 },
    icon: { type: String, trim: true, maxlength: 16 },
    color: { type: String, trim: true, match: [/^#[0-9a-fA-F]{6}$/, 'color must be a hex value like #15803d'] },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, id: false }
);

// Synchronous hook (no `next` callback) - works across Mongoose versions.
categorySchema.pre('validate', function () {
  if (this.isModified('name') || !this.slug) this.slug = slugify(this.name);
});

const toJSON = { virtuals: true, versionKey: false };
categorySchema.set('toJSON', toJSON);
categorySchema.set('toObject', toJSON);

module.exports = mongoose.models.Category || mongoose.model('Category', categorySchema);
