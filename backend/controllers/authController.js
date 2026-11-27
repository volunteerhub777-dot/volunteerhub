'use strict';

const { Organization } = require('../models');
const { syncUser } = require('../services/authService');
const { ok } = require('../utils/response');
const asyncHandler = require('../utils/asyncHandler');

/** POST /api/auth/sync - create the Mongo profile on first login (idempotent). */
exports.sync = asyncHandler(async (req, res) => {
  const { user, organization } = await syncUser(req.authUser);
  ok(res, { user, organization });
});

/** GET /api/auth/me */
exports.me = asyncHandler(async (req, res) => {
  const organization = req.user.organization ? await Organization.findById(req.user.organization) : null;
  ok(res, { user: req.user, organization });
});
