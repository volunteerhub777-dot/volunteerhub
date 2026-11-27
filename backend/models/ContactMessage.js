'use strict';

/**
 * CONTACT MESSAGE  (collection: contactmessages)
 * ---------------------------------------------------------------------------
 * Design notes
 *  - A message from the public "Contact us" form. Anyone can send one, so it is
 *    deliberately NOT tied to a User: `name` and `email` are copied into the
 *    document (they are what the visitor typed, even if they have an account).
 *  - `user` is an OPTIONAL reference, filled only when the sender was logged in
 *    (optionalAuth). It lets an admin see "this is a registered volunteer"
 *    without a join being required to read the message itself.
 *  - NOT embedded anywhere: messages are an unbounded, append-mostly inbox that
 *    admins page through and triage by `status` (new -> read -> archived), so
 *    they are their own collection with an index on { status, createdAt }.
 *  - No update path for the content: only `status` changes after creation.
 */

const mongoose = require('mongoose');
const { Schema } = mongoose;

const STATUSES = ['new', 'read', 'archived'];

const contactMessageSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    subject: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    message: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
    status: { type: String, enum: STATUSES, default: 'new' },
    user: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, id: false }
);

contactMessageSchema.index({ status: 1, createdAt: -1 });

const toJSON = { virtuals: true, versionKey: false };
contactMessageSchema.set('toJSON', toJSON);
contactMessageSchema.set('toObject', toJSON);

const ContactMessage = mongoose.models.ContactMessage || mongoose.model('ContactMessage', contactMessageSchema);
ContactMessage.STATUSES = STATUSES;
module.exports = ContactMessage;
