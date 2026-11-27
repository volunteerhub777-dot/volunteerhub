'use strict';

const { User, Organization, Opportunity, VolunteerHours } = require('../models');
const { T } = require('../utils/helpers');
const { ok } = require('../utils/response');
const asyncHandler = require('../utils/asyncHandler');

/** GET /api/stats/public - headline numbers for the landing page. */
exports.publicStats = asyncHandler(async (req, res) => {
  const [volunteers, organizations, opportunities, hoursRow] = await Promise.all([
    User.countDocuments({ role: 'volunteer', status: 'active' }),
    Organization.countDocuments({ verificationStatus: T({ $ne: 'rejected' }) }),
    Opportunity.countDocuments({ status: 'open', endDate: T({ $gte: new Date() }) }),
    VolunteerHours.aggregate([
      { $match: { attendanceStatus: { $in: VolunteerHours.COUNTED } } },
      { $group: { _id: null, total: { $sum: '$hours' } } },
    ]),
  ]);
  ok(res, { volunteers, organizations, opportunities, hours: Math.round(hoursRow[0]?.total || 0) });
});
