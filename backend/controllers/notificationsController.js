'use strict';

const { Notification } = require('../models');
const ApiError = require('../utils/ApiError');
const { str } = require('../utils/helpers');
const { ok } = require('../utils/response');
const { getPagination, paginated } = require('../utils/pagination');
const asyncHandler = require('../utils/asyncHandler');

/** GET /api/notifications?unread=true&page&limit */
exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 20, maxLimit: 50 });
  const filter = { user: req.user._id };
  if (str(req.query.unread) === 'true') filter.isRead = false;
  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, isRead: false }),
  ]);
  ok(res, { ...paginated(items, total, page, limit), unreadCount });
});

/** GET /api/notifications/unread-count */
exports.unreadCount = asyncHandler(async (req, res) => {
  ok(res, { count: await Notification.countDocuments({ user: req.user._id, isRead: false }) });
});

/** PATCH /api/notifications/read-all */
exports.readAll = asyncHandler(async (req, res) => {
  const r = await Notification.updateMany({ user: req.user._id, isRead: false }, { $set: { isRead: true, readAt: new Date() } });
  ok(res, { updated: r.modifiedCount });
});

/** PATCH /api/notifications/:id/read */
exports.markRead = asyncHandler(async (req, res) => {
  const n = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { $set: { isRead: true, readAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!n) throw ApiError.notFound('Notification not found');
  ok(res, n);
});

/** DELETE /api/notifications/:id (own only) */
exports.remove = asyncHandler(async (req, res) => {
  const r = await Notification.deleteOne({ _id: req.params.id, user: req.user._id });
  if (!r.deletedCount) throw ApiError.notFound('Notification not found');
  ok(res, { deleted: true });
});
