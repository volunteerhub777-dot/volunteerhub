'use strict';

const { ContactMessage } = require('../models');
const { created } = require('../utils/response');
const asyncHandler = require('../utils/asyncHandler');
const activity = require('../services/activityService');

/** POST /api/contact (public; optionalAuth adds the sender's account when logged in) */
exports.create = asyncHandler(async (req, res) => {
  const { name, email, subject, message } = req.body;
  const doc = await ContactMessage.create({ name, email, subject, message, user: req.user ? req.user._id : undefined });
  await activity.log(req.user || null, 'contact.received', 'ContactMessage', doc._id, `New contact message from ${doc.name}: "${doc.subject}"`);
  created(res, { received: true, id: doc._id });
});
