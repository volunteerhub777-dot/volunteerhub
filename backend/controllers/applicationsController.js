'use strict';

const { Application } = require('../models');
const { str } = require('../utils/helpers');
const { ok, created } = require('../utils/response');
const { getPagination, paginated } = require('../utils/pagination');
const asyncHandler = require('../utils/asyncHandler');
const { oppPopulate } = require('../utils/populate');
const service = require('../services/applicationService');

const withOpportunity = { path: 'opportunity', populate: oppPopulate };

/** POST /api/applications { opportunityId, message } */
exports.create = asyncHandler(async (req, res) => {
  const application = await service.apply({
    volunteer: req.user,
    opportunityId: req.body.opportunityId,
    message: req.body.message,
  });
  await application.populate(withOpportunity);
  created(res, application);
});

/** GET /api/applications/me?status */
exports.mine = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 50, maxLimit: 100 });
  const filter = { volunteer: req.user._id };
  const status = str(req.query.status);
  if (Application.STATUSES.includes(status)) filter.status = status;
  const [apps, total] = await Promise.all([
    Application.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate(withOpportunity),
    Application.countDocuments(filter),
  ]);
  ok(res, paginated(apps, total, page, limit));
});

/** PATCH /api/applications/:id/cancel */
exports.cancel = asyncHandler(async (req, res) => {
  const application = await service.cancel({ applicationId: req.params.id, user: req.user });
  await application.populate(withOpportunity);
  ok(res, application);
});

/** PATCH /api/applications/:id/status { status, note } (owner organization or admin) */
exports.setStatus = asyncHandler(async (req, res) => {
  const application = await service.decide({
    applicationId: req.params.id,
    status: req.body.status,
    note: req.body.note,
    actor: req.user,
  });
  await application.populate([
    { path: 'volunteer', select: 'fullName email phone skills bio location totalHours' },
    { path: 'opportunity', select: 'title startDate endDate volunteersNeeded acceptedCount status' },
  ]);
  ok(res, application);
});
