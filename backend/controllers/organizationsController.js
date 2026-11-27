'use strict';

const { Organization, Opportunity, Application, VolunteerHours, Category } = require('../models');
const ApiError = require('../utils/ApiError');
const { T, pick, str } = require('../utils/helpers');
const { ok } = require('../utils/response');
const { getPagination, paginated, listOf } = require('../utils/pagination');
const asyncHandler = require('../utils/asyncHandler');
const { oppPopulate, ORG_PUBLIC } = require('../utils/populate');
const { countsByOpportunity } = require('../services/applicationService');

const ORG_FIELDS = ['name', 'description', 'mission', 'logoUrl', 'website', 'contact', 'location', 'focusAreas'];
const STATUSES = ['draft', 'open', 'closed', 'completed', 'cancelled'];

async function myOrganization(req) {
  const org = req.user.organization ? await Organization.findById(req.user.organization) : null;
  if (!org) throw ApiError.notFound('Organization profile not found');
  return org;
}

/** GET /api/organizations/:id - public profile + its open opportunities. */
exports.getPublic = asyncHandler(async (req, res) => {
  const org = await Organization.findById(req.params.id)
    .select(ORG_PUBLIC)
    .populate('focusAreas', 'name slug icon color');
  if (!org) throw ApiError.notFound('Organization not found');
  const opportunities = await Opportunity.find({
    organization: org._id,
    status: 'open',
    endDate: T({ $gte: new Date() }),
  })
    .sort({ startDate: 1 })
    .populate(oppPopulate);
  ok(res, { ...org.toJSON(), opportunities });
});

/** GET /api/organizations/me */
exports.getMine = asyncHandler(async (req, res) => {
  const org = await myOrganization(req);
  await org.populate('focusAreas', 'name slug icon color');
  ok(res, org);
});

/** PUT /api/organizations/me */
exports.updateMine = asyncHandler(async (req, res) => {
  const org = await myOrganization(req);
  const data = pick(req.body, ORG_FIELDS);

  if (data.focusAreas !== undefined) {
    const ids = [...new Set((Array.isArray(data.focusAreas) ? data.focusAreas : []).map(String))].slice(0, 10);
    const found = await Category.find({ _id: T({ $in: ids }) }).select('_id');
    data.focusAreas = found.map((c) => c._id);
  }
  for (const group of ['contact', 'location']) {
    if (data[group] !== undefined) {
      const src = data[group] || {};
      const allowed = group === 'contact' ? ['email', 'phone', 'website'] : ['address', 'city', 'country'];
      for (const k of allowed) if (typeof src[k] === 'string') org.set(`${group}.${k}`, src[k]);
      delete data[group];
    }
  }
  org.set(data);
  await org.save();
  await org.populate('focusAreas', 'name slug icon color');
  ok(res, org);
});

/** GET /api/organizations/me/dashboard */
exports.dashboard = asyncHandler(async (req, res) => {
  const org = await myOrganization(req);
  const orgId = org._id;

  const [totalOpportunities, openOpportunities, statusRows, acceptedVolunteers, hoursRow, latestOpps, recentApplications] =
    await Promise.all([
      Opportunity.countDocuments({ organization: orgId }),
      Opportunity.countDocuments({ organization: orgId, status: 'open' }),
      Application.aggregate([{ $match: { organization: orgId } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
      Application.distinct('volunteer', { organization: orgId, status: 'accepted' }),
      VolunteerHours.aggregate([
        { $match: { organization: orgId, attendanceStatus: { $in: VolunteerHours.COUNTED } } },
        { $group: { _id: null, total: { $sum: '$hours' } } },
      ]),
      Opportunity.find({ organization: orgId }).sort({ createdAt: -1 }).limit(5).populate('category', 'name slug icon color'),
      Application.find({ organization: orgId })
        .sort({ createdAt: -1 })
        .limit(8)
        .populate('volunteer', 'fullName email avatarUrl skills')
        .populate('opportunity', 'title startDate'),
    ]);

  const applicationsByStatus = { pending: 0, accepted: 0, rejected: 0, cancelled: 0 };
  for (const r of statusRows) applicationsByStatus[r._id] = r.n;
  const totalApplications = Object.values(applicationsByStatus).reduce((a, b) => a + b, 0);

  const counts = await countsByOpportunity(latestOpps.map((o) => o._id));
  const opportunities = latestOpps.map((o) => ({ ...o.toJSON(), applicationCounts: counts.get(String(o._id)) }));

  ok(res, {
    organization: org,
    stats: {
      totalOpportunities,
      openOpportunities,
      totalApplications,
      pendingApplications: applicationsByStatus.pending,
      acceptedVolunteers: acceptedVolunteers.length,
      totalHours: Math.round((hoursRow[0]?.total || 0) * 100) / 100,
    },
    opportunities,
    recentApplications,
    applicationsByStatus,
  });
});

/** GET /api/organizations/me/opportunities?status */
exports.myOpportunities = asyncHandler(async (req, res) => {
  const org = await myOrganization(req);
  const { page, limit, skip } = getPagination(req, { defaultLimit: 50, maxLimit: 100 });
  const filter = { organization: org._id };
  const status = str(req.query.status);
  if (STATUSES.includes(status)) filter.status = status;
  const [opps, total] = await Promise.all([
    Opportunity.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('category', 'name slug icon color'),
    Opportunity.countDocuments(filter),
  ]);
  const counts = await countsByOpportunity(opps.map((o) => o._id));
  const items = opps.map((o) => ({ ...o.toJSON(), applicationCounts: counts.get(String(o._id)) }));
  ok(res, paginated(items, total, page, limit));
});

/** GET /api/organizations/me/volunteers - accepted volunteers grouped per person. */
exports.myVolunteers = asyncHandler(async (req, res) => {
  const org = await myOrganization(req);
  const [apps, hoursRows] = await Promise.all([
    Application.find({ organization: org._id, status: 'accepted' })
      .populate('volunteer', 'fullName email skills totalHours avatarUrl')
      .populate('opportunity', 'title startDate')
      .sort({ decidedAt: -1 }),
    VolunteerHours.aggregate([
      { $match: { organization: org._id, attendanceStatus: { $in: VolunteerHours.COUNTED } } },
      { $group: { _id: '$volunteer', hours: { $sum: '$hours' } } },
    ]),
  ]);
  const hoursBy = new Map(hoursRows.map((r) => [String(r._id), r.hours]));
  const groups = new Map();
  for (const a of apps) {
    if (!a.volunteer || !a.opportunity) continue;
    const key = String(a.volunteer._id);
    if (!groups.has(key)) {
      groups.set(key, {
        volunteer: pick(a.volunteer.toJSON(), ['_id', 'fullName', 'email', 'skills', 'totalHours', 'avatarUrl']),
        opportunities: [],
        hoursWithOrg: hoursBy.get(key) || 0,
      });
    }
    groups.get(key).opportunities.push({ _id: a.opportunity._id, title: a.opportunity.title, startDate: a.opportunity.startDate });
  }
  const items = [...groups.values()].sort((a, b) => a.volunteer.fullName.localeCompare(b.volunteer.fullName));
  ok(res, listOf(items));
});
