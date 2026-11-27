'use strict';

const { VolunteerHours } = require('../models');
const { ok, created } = require('../utils/response');
const { getPagination, paginated } = require('../utils/pagination');
const asyncHandler = require('../utils/asyncHandler');
const service = require('../services/hoursService');

/** POST /api/hours { applicationId, date, hours, attendanceStatus, notes } */
exports.create = asyncHandler(async (req, res) => {
  const { applicationId, date, hours, attendanceStatus, notes } = req.body;
  const record = await service.recordHours({ actor: req.user, applicationId, date, hours, attendanceStatus, notes });
  created(res, record);
});

/** PUT /api/hours/:id */
exports.update = asyncHandler(async (req, res) => {
  const { date, hours, attendanceStatus, notes } = req.body;
  const record = await service.updateHours({ actor: req.user, id: req.params.id, date, hours, attendanceStatus, notes });
  ok(res, record);
});

/** DELETE /api/hours/:id */
exports.remove = asyncHandler(async (req, res) => {
  await service.deleteHours({ actor: req.user, id: req.params.id });
  ok(res, { deleted: true });
});

/** GET /api/hours/me (volunteer) */
exports.mine = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 50, maxLimit: 100 });
  const filter = { volunteer: req.user._id };
  const [items, total] = await Promise.all([
    VolunteerHours.find(filter).sort({ date: -1 }).skip(skip).limit(limit),
    VolunteerHours.countDocuments(filter),
  ]);
  ok(res, { ...paginated(items, total, page, limit), totalHours: req.user.totalHours || 0 });
});
