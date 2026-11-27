'use strict';

const { Opportunity, Category, Organization, Application, VolunteerHours } = require('../models');
const ApiError = require('../utils/ApiError');
const { T, pick, sameId, str, escapeRegex, normalizeTags, toId, isValidId } = require('../utils/helpers');
const { ok, created } = require('../utils/response');
const { getPagination, paginated } = require('../utils/pagination');
const asyncHandler = require('../utils/asyncHandler');
const { oppPopulate, ORG_PUBLIC, VOLUNTEER_BRIEF } = require('../utils/populate');
const { assertCanManageOrg } = require('../services/permissions');
const { deleteOpportunity, notifyApplicants } = require('../services/opportunityService');
const { notifyMany } = require('../services/notificationService');
const activity = require('../services/activityService');

const STATUSES = ['draft', 'open', 'closed', 'completed', 'cancelled'];
const BASE_FIELDS = [
  'title', 'description', 'category', 'location', 'startDate', 'endDate', 'durationHours',
  'applicationDeadline', 'requiredSkills', 'requirements', 'volunteersNeeded', 'status', 'imageUrl',
];

function parseDate(v, endOfDay = false) {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(s)) d.setUTCHours(23, 59, 59, 999);
  return d;
}

/** Builds the Mongo filter for the public listing. Returns null when the filter can match nothing. */
async function buildListFilter(req, isAdmin) {
  const filter = {};
  const q = req.query;

  if (isAdmin) {
    const status = str(q.status);
    if (STATUSES.includes(status)) filter.status = status;
  } else {
    filter.status = 'open';
    filter.endDate = T({ $gte: new Date() });
  }

  // `category` accepts one slug/id or a comma-separated list of them (multi-select filter).
  const wanted = [...new Set(str(q.category).split(',').map((c) => c.trim()).filter(Boolean))].slice(0, 20);
  if (wanted.length) {
    const ids = wanted.filter(isValidId).map(toId);
    const slugs = wanted.filter((c) => !isValidId(c)).map((c) => c.toLowerCase());
    const found = slugs.length ? await Category.find({ slug: T({ $in: slugs }) }).select('_id') : [];
    const all = [...ids, ...found.map((c) => c._id)];
    if (!all.length) return null;
    filter.category = all.length === 1 ? all[0] : T({ $in: all });
  }

  const city = str(q.city);
  if (city) filter['location.city'] = new RegExp(`^${escapeRegex(city)}$`, 'i');

  const from = parseDate(q.dateFrom);
  const to = parseDate(q.dateTo, true);
  if (from || to) {
    const range = {};
    if (from) range.$gte = from;
    if (to) range.$lte = to;
    filter.startDate = T(range);
  }

  const skills = normalizeTags(str(q.skills).split(','), 15);
  if (skills.length) filter.requiredSkills = T({ $in: skills });

  if (str(q.remote) === 'true') filter['location.type'] = 'remote';
  if (str(q.featured) === 'true') filter.isFeatured = true;
  return filter;
}

/** Keyword search: MongoDB text index first (stemming, weights), regex fallback for partial words. */
async function applyKeyword(filter, keyword) {
  const textFilter = { ...filter, $text: T({ $search: keyword }) };
  const textTotal = await Opportunity.countDocuments(textFilter);
  if (textTotal > 0) return { filter: textFilter, total: textTotal };

  const terms = keyword.split(/\s+/).filter(Boolean).slice(0, 5).map((t) => new RegExp(escapeRegex(t), 'i'));
  const regexFilter = {
    ...filter,
    $and: terms.map((rx) => ({ $or: [{ title: rx }, { description: rx }, { requiredSkills: rx }] })),
  };
  return { filter: regexFilter, total: await Opportunity.countDocuments(regexFilter) };
}

/** GET /api/opportunities */
exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req);
  const isAdmin = req.user && req.user.role === 'admin';
  let filter = await buildListFilter(req, isAdmin);
  if (!filter) return ok(res, paginated([], 0, page, limit));

  let total;
  const keyword = str(req.query.q).slice(0, 100);
  if (keyword) {
    ({ filter, total } = await applyKeyword(filter, keyword));
  } else {
    total = await Opportunity.countDocuments(filter);
  }

  const sort = str(req.query.sort) || 'soonest';
  let items;
  if (sort === 'spots') {
    // spotsLeft is a derived value, so sort with an aggregation and then hydrate the page of ids.
    const rows = await Opportunity.aggregate([
      { $match: filter },
      { $addFields: { spotsLeft: { $max: [0, { $subtract: ['$volunteersNeeded', '$acceptedCount'] }] } } },
      { $sort: { spotsLeft: -1, startDate: 1, _id: 1 } },
      { $skip: skip },
      { $limit: limit },
      { $project: { _id: 1 } },
    ]);
    const ids = rows.map((r) => r._id);
    const docs = await Opportunity.find({ _id: T({ $in: ids }) }).populate(oppPopulate);
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    items = ids.map((id) => byId.get(String(id))).filter(Boolean);
  } else {
    const order = sort === 'newest' ? { createdAt: -1, _id: -1 } : { startDate: 1, _id: 1 };
    items = await Opportunity.find(filter).sort(order).skip(skip).limit(limit).populate(oppPopulate);
  }
  ok(res, paginated(items, total, page, limit));
});

/** GET /api/opportunities/cities - distinct cities of open, upcoming on-site opportunities (for the Location filter). */
exports.cities = asyncHandler(async (req, res) => {
  const cities = await Opportunity.distinct('location.city', {
    status: 'open',
    endDate: T({ $gte: new Date() }),
    'location.type': T({ $ne: 'remote' }),
    'location.city': T({ $nin: [null, ''] }),
  });
  ok(res, cities.filter((c) => typeof c === 'string' && c.trim()).sort((a, b) => a.localeCompare(b)));
});

/** GET /api/opportunities/:id (optionalAuth) */
exports.getOne = asyncHandler(async (req, res) => {
  const opp = await Opportunity.findById(req.params.id)
    .populate({ path: 'organization', select: ORG_PUBLIC })
    .populate('category', 'name slug icon color');
  if (!opp) throw ApiError.notFound('Opportunity not found');

  const orgId = opp.organization?._id || opp.organization;
  if (opp.status === 'draft') {
    const canSee = req.user && (req.user.role === 'admin' || (req.user.role === 'organization' && sameId(req.user.organization, orgId)));
    if (!canSee) throw ApiError.notFound('Opportunity not found');
  }

  const data = opp.toJSON();
  data.myApplication = null;
  if (req.user && req.user.role === 'volunteer') {
    const app = await Application.findOne({ volunteer: req.user._id, opportunity: opp._id }).select('status');
    if (app) data.myApplication = { _id: app._id, status: app.status };
  }
  ok(res, data);
});

/** Validates / normalises the whitelisted body fields (PUT is allowed to be partial). */
async function cleanBody(body, { isAdmin = false } = {}) {
  const data = pick(body, BASE_FIELDS);
  if (isAdmin && body.isFeatured !== undefined) data.isFeatured = body.isFeatured === true || body.isFeatured === 'true';
  if (data.requiredSkills !== undefined) data.requiredSkills = normalizeTags(data.requiredSkills, 15);
  if (data.requirements !== undefined) {
    data.requirements = Array.isArray(data.requirements)
      ? data.requirements.filter((r) => typeof r === 'string').map((r) => r.trim()).filter(Boolean).slice(0, 10)
      : [];
  }
  if (data.location !== undefined) {
    const l = data.location || {};
    data.location = {
      type: l.type === 'remote' ? 'remote' : l.type === 'onsite' ? 'onsite' : undefined,
      address: typeof l.address === 'string' ? l.address : undefined,
      city: typeof l.city === 'string' ? l.city : undefined,
      country: typeof l.country === 'string' ? l.country : undefined,
    };
  }
  if (data.applicationDeadline === '' || data.applicationDeadline === null) data.applicationDeadline = null;
  if (data.category !== undefined) {
    const cat = await Category.findOne({ _id: data.category, isActive: true }).select('_id');
    if (!cat) throw ApiError.badRequest('Selected category does not exist or is inactive', [{ field: 'category', message: 'Category not found' }]);
  }
  return data;
}

/** POST /api/opportunities (organization) */
exports.create = asyncHandler(async (req, res) => {
  const orgId = req.user.organization;
  if (!orgId) throw ApiError.forbidden('Your account has no organization profile.');
  const org = await Organization.findById(orgId).select('verificationStatus name');
  if (!org) throw ApiError.forbidden('Your account has no organization profile.');
  if (org.verificationStatus === 'rejected') {
    throw ApiError.forbidden('Your organization was rejected by the administrators and cannot publish opportunities.');
  }

  const data = await cleanBody(req.body);
  if (new Date(data.startDate) < new Date()) {
    throw ApiError.badRequest('Start date must be in the future', [{ field: 'startDate', message: 'Start date must be in the future' }]);
  }
  if (!['draft', 'open'].includes(data.status)) data.status = 'open';

  const opp = await Opportunity.create({ ...data, organization: orgId, createdBy: req.user._id, acceptedCount: 0 });
  await activity.log(req.user, 'opportunity.created', 'Opportunity', opp._id, `${org.name} published "${opp.title}"`);
  await opp.populate(oppPopulate);
  created(res, opp);
});

/** PUT /api/opportunities/:id (owner organization or admin) */
exports.update = asyncHandler(async (req, res) => {
  const opp = await Opportunity.findById(req.params.id);
  if (!opp) throw ApiError.notFound('Opportunity not found');
  assertCanManageOrg(req.user, opp.organization);

  const data = await cleanBody(req.body, { isAdmin: req.user.role === 'admin' });
  if (data.volunteersNeeded !== undefined && data.volunteersNeeded < opp.acceptedCount) {
    throw ApiError.badRequest(`Volunteers needed cannot be lower than the ${opp.acceptedCount} already accepted`, [
      { field: 'volunteersNeeded', message: `Cannot be lower than the ${opp.acceptedCount} already accepted` },
    ]);
  }

  const before = { start: +opp.startDate, end: +opp.endDate, status: opp.status };
  const { location, ...rest } = data;
  opp.set(rest);
  if (location) {
    for (const [k, v] of Object.entries(location)) if (v !== undefined) opp.set(`location.${k}`, v);
  }
  await opp.save();

  const datesChanged = +opp.startDate !== before.start || +opp.endDate !== before.end;
  const nowCancelled = before.status !== 'cancelled' && opp.status === 'cancelled';
  if (nowCancelled) {
    await notifyApplicants(opp, {
      title: 'Opportunity cancelled',
      message: `"${opp.title}" has been cancelled by the organizer.`,
    });
  } else if (datesChanged) {
    await notifyApplicants(opp, {
      title: 'Opportunity dates changed',
      message: `The dates of "${opp.title}" have changed. Please check the new schedule.`,
    });
  }
  await activity.log(req.user, 'opportunity.updated', 'Opportunity', opp._id, `Opportunity "${opp.title}" was updated`);
  await opp.populate(oppPopulate);
  ok(res, opp);
});

/** DELETE /api/opportunities/:id (owner organization or admin) */
exports.remove = asyncHandler(async (req, res) => {
  const opp = await Opportunity.findById(req.params.id);
  if (!opp) throw ApiError.notFound('Opportunity not found');
  assertCanManageOrg(req.user, opp.organization);
  const result = await deleteOpportunity(opp, req.user);
  ok(res, { deleted: true, ...result });
});

async function loadManaged(req) {
  const opp = await Opportunity.findById(req.params.id);
  if (!opp) throw ApiError.notFound('Opportunity not found');
  assertCanManageOrg(req.user, opp.organization);
  return opp;
}

/** GET /api/opportunities/:id/applications?status */
exports.applications = asyncHandler(async (req, res) => {
  const opp = await loadManaged(req);
  const { page, limit, skip } = getPagination(req, { defaultLimit: 50, maxLimit: 100 });
  const filter = { opportunity: opp._id };
  const status = str(req.query.status);
  if (Application.STATUSES.includes(status)) filter.status = status;

  const [apps, total] = await Promise.all([
    Application.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('volunteer', VOLUNTEER_BRIEF),
    Application.countDocuments(filter),
  ]);
  const rows = await VolunteerHours.aggregate([
    { $match: { application: { $in: apps.map((a) => a._id) } } },
    {
      $group: {
        _id: '$application',
        hours: { $sum: { $cond: [{ $in: ['$attendanceStatus', VolunteerHours.COUNTED] }, '$hours', 0] } },
        entries: { $sum: 1 },
      },
    },
  ]);
  const hoursByApp = new Map(rows.map((r) => [String(r._id), r]));
  const items = apps.map((a) => {
    const json = a.toJSON();
    const h = hoursByApp.get(String(a._id));
    json.hoursRecorded = h ? h.hours : 0;
    json.hoursEntries = h ? h.entries : 0;
    return json;
  });
  ok(res, { ...paginated(items, total, page, limit), opportunity: { _id: opp._id, title: opp.title, status: opp.status, startDate: opp.startDate, endDate: opp.endDate, volunteersNeeded: opp.volunteersNeeded, acceptedCount: opp.acceptedCount } });
});

/** POST /api/opportunities/:id/announcements */
exports.announce = asyncHandler(async (req, res) => {
  const opp = await loadManaged(req);
  const apps = await Application.find({ opportunity: opp._id, status: 'accepted' }).select('volunteer').lean();
  const count = await notifyMany(
    apps.map((a) => a.volunteer),
    {
      title: req.body.title,
      message: req.body.message,
      type: 'announcement',
      link: `/opportunity-details.html?id=${opp._id}`,
    }
  );
  await activity.log(req.user, 'opportunity.announcement', 'Opportunity', opp._id, `Announcement sent for "${opp.title}" to ${count} volunteer(s)`);
  ok(res, { count, notified: count });
});

/** GET /api/opportunities/:id/hours */
exports.hours = asyncHandler(async (req, res) => {
  const opp = await loadManaged(req);
  const { page, limit, skip } = getPagination(req, { defaultLimit: 50, maxLimit: 100 });
  const filter = { opportunity: opp._id };
  const [items, total] = await Promise.all([
    VolunteerHours.find(filter).sort({ date: -1 }).skip(skip).limit(limit).populate('volunteer', 'fullName email avatarUrl'),
    VolunteerHours.countDocuments(filter),
  ]);
  ok(res, paginated(items, total, page, limit));
});
