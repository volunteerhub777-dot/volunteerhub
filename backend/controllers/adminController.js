'use strict';

const { User, Organization, Opportunity, Application, VolunteerHours, ActivityLog, ContactMessage } = require('../models');
const ApiError = require('../utils/ApiError');
const { T, str, escapeRegex, sameId } = require('../utils/helpers');
const { ok } = require('../utils/response');
const { getPagination, paginated } = require('../utils/pagination');
const asyncHandler = require('../utils/asyncHandler');
const { oppPopulate } = require('../utils/populate');
const { notify } = require('../services/notificationService');
const { notifyApplicants } = require('../services/opportunityService');
const { deleteUserCascade } = require('../services/userService');
const activity = require('../services/activityService');

const ROLES = ['volunteer', 'organization', 'admin'];
const OPP_STATUSES = ['draft', 'open', 'closed', 'completed', 'cancelled'];

/** GET /api/admin/stats */
exports.stats = asyncHandler(async (req, res) => {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const monthly = (Model) =>
    Model.aggregate([
      { $match: { createdAt: { $gte: monthStart } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, n: { $sum: 1 } } },
    ]);

  const [
    users, volunteers, organizations, admins, opportunities, openOpportunities, applications, hoursRow,
    statusRows, categoryRows, mUsers, mOpps, mApps, topOppRows, topVolRows,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ role: 'volunteer' }),
    Organization.countDocuments(),
    User.countDocuments({ role: 'admin' }),
    Opportunity.countDocuments(),
    Opportunity.countDocuments({ status: 'open', endDate: T({ $gte: now }) }),
    Application.countDocuments(),
    VolunteerHours.aggregate([
      { $match: { attendanceStatus: { $in: VolunteerHours.COUNTED } } },
      { $group: { _id: null, total: { $sum: '$hours' } } },
    ]),
    Application.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Opportunity.aggregate([
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'cat' } },
      { $unwind: { path: '$cat', preserveNullAndEmptyArrays: true } },
      { $project: { _id: 0, name: { $ifNull: ['$cat.name', 'Uncategorized'] }, count: 1, color: '$cat.color' } },
      { $sort: { count: -1 } },
    ]),
    monthly(User),
    monthly(Opportunity),
    monthly(Application),
    Opportunity.aggregate([
      { $group: { _id: '$organization', opportunities: { $sum: 1 } } },
      { $sort: { opportunities: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'organizations', localField: '_id', foreignField: '_id', as: 'org' } },
      { $unwind: '$org' },
      { $project: { _id: 1, name: '$org.name', opportunities: 1 } },
    ]),
    Application.aggregate([
      { $match: { status: 'accepted' } },
      { $group: { _id: '$organization', volunteers: { $addToSet: '$volunteer' } } },
      { $project: { volunteers: { $size: '$volunteers' } } },
    ]),
  ]);

  const applicationsByStatus = { pending: 0, accepted: 0, rejected: 0, cancelled: 0 };
  for (const r of statusRows) applicationsByStatus[r._id] = r.n;

  const idx = (rows) => new Map(rows.map((r) => [r._id, r.n]));
  const [u, o, a] = [idx(mUsers), idx(mOpps), idx(mApps)];
  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    months.push({ month: key, users: u.get(key) || 0, opportunities: o.get(key) || 0, applications: a.get(key) || 0 });
  }

  const volByOrg = new Map(topVolRows.map((r) => [String(r._id), r.volunteers]));
  ok(res, {
    totals: {
      users, volunteers, organizations, admins, opportunities, openOpportunities, applications,
      hours: Math.round((hoursRow[0]?.total || 0) * 100) / 100,
    },
    applicationsByStatus,
    opportunitiesByCategory: categoryRows,
    monthly: months,
    topOrganizations: topOppRows.map((r) => ({ _id: r._id, name: r.name, opportunities: r.opportunities, volunteers: volByOrg.get(String(r._id)) || 0 })),
  });
});

/** GET /api/admin/users?role&status&q&page&limit */
exports.listUsers = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 20, maxLimit: 50 });
  const filter = {};
  const role = str(req.query.role);
  const status = str(req.query.status);
  const q = str(req.query.q).slice(0, 80);
  if (ROLES.includes(role)) filter.role = role;
  if (['active', 'suspended'].includes(status)) filter.status = status;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ fullName: rx }, { email: rx }];
  }
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('organization', 'name verificationStatus'),
    User.countDocuments(filter),
  ]);
  ok(res, paginated(items, total, page, limit));
});

/** PATCH /api/admin/users/:id { role?, status? } */
exports.updateUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User not found');
  if (sameId(user._id, req.user._id)) {
    throw ApiError.forbidden('You cannot change your own role or status.');
  }
  const { role, status } = req.body;
  const changes = [];

  if (role !== undefined && role !== user.role) {
    const previous = user.role;
    user.role = role;
    if (role === 'organization' && !user.organization) {
      const existing = await Organization.findOne({ owner: user._id });
      const org = existing || (await Organization.create({
        owner: user._id,
        name: `${user.fullName}'s organization`.slice(0, 120),
        contact: { email: user.email },
      }));
      user.organization = org._id;
    }
    changes.push(`role ${previous} -> ${role}`);
  }
  if (status !== undefined && status !== user.status) {
    changes.push(`status ${user.status} -> ${status}`);
    user.status = status;
  }
  if (changes.length) {
    await user.save();
    await activity.log(req.user, 'user.role_changed', 'User', user._id, `Admin changed ${user.email}: ${changes.join(', ')}`);
    await notify(user._id, {
      title: 'Your account was updated',
      message: `An administrator updated your account (${changes.join(', ')}).`,
      type: 'system',
    });
  }
  ok(res, user);
});

/** DELETE /api/admin/users/:id */
exports.deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User not found');
  if (sameId(user._id, req.user._id)) throw ApiError.forbidden('You cannot delete your own account from the admin panel.');
  const summary = await deleteUserCascade(user, req.user);
  ok(res, { deleted: true, ...summary });
});

/** GET /api/admin/organizations?verificationStatus&q&page */
exports.listOrganizations = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 20, maxLimit: 50 });
  const filter = {};
  const vs = str(req.query.verificationStatus);
  const q = str(req.query.q).slice(0, 80);
  if (['pending', 'verified', 'rejected'].includes(vs)) filter.verificationStatus = vs;
  if (q) filter.name = new RegExp(escapeRegex(q), 'i');
  const [orgs, total] = await Promise.all([
    Organization.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('owner', 'fullName email status'),
    Organization.countDocuments(filter),
  ]);
  const rows = await Opportunity.aggregate([
    { $match: { organization: { $in: orgs.map((o) => o._id) } } },
    { $group: { _id: '$organization', n: { $sum: 1 } } },
  ]);
  const counts = new Map(rows.map((r) => [String(r._id), r.n]));
  const items = orgs.map((o) => ({ ...o.toJSON(), opportunityCount: counts.get(String(o._id)) || 0 }));
  ok(res, paginated(items, total, page, limit));
});

/** PATCH /api/admin/organizations/:id { verificationStatus } */
exports.updateOrganization = asyncHandler(async (req, res) => {
  const org = await Organization.findById(req.params.id);
  if (!org) throw ApiError.notFound('Organization not found');
  const next = req.body.verificationStatus;
  if (next !== org.verificationStatus) {
    org.verificationStatus = next;
    await org.save();
    const text = { verified: 'has been verified', rejected: 'was rejected', pending: 'is pending review again' }[next];
    await notify(org.owner, {
      title: 'Organization verification update',
      message: `Your organization "${org.name}" ${text}.`,
      type: 'system',
      link: '/organization-profile.html',
    });
    await activity.log(req.user, `organization.${next}`, 'Organization', org._id, `Organization "${org.name}" marked ${next}`);
  }
  ok(res, org);
});

/** GET /api/admin/opportunities?status&q&page */
exports.listOpportunities = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 20, maxLimit: 50 });
  const filter = {};
  const status = str(req.query.status);
  const q = str(req.query.q).slice(0, 80);
  if (OPP_STATUSES.includes(status)) filter.status = status;
  if (q) filter.title = new RegExp(escapeRegex(q), 'i');
  const [items, total] = await Promise.all([
    Opportunity.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate(oppPopulate),
    Opportunity.countDocuments(filter),
  ]);
  ok(res, paginated(items, total, page, limit));
});

/** PATCH /api/admin/opportunities/:id { status?, isFeatured? } */
exports.updateOpportunity = asyncHandler(async (req, res) => {
  const opp = await Opportunity.findById(req.params.id);
  if (!opp) throw ApiError.notFound('Opportunity not found');
  const { status, isFeatured } = req.body;
  const wasCancelled = opp.status === 'cancelled';
  if (status !== undefined) opp.status = status;
  if (isFeatured !== undefined) opp.isFeatured = isFeatured === true || isFeatured === 'true';
  await opp.save();
  if (status === 'cancelled' && !wasCancelled) {
    await notifyApplicants(opp, { title: 'Opportunity cancelled', message: `"${opp.title}" has been cancelled by an administrator.` });
  }
  await activity.log(req.user, 'opportunity.moderated', 'Opportunity', opp._id, `Admin updated "${opp.title}" (status: ${opp.status}, featured: ${opp.isFeatured})`);
  await opp.populate(oppPopulate);
  ok(res, opp);
});

/** GET /api/admin/applications?status&page */
exports.listApplications = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 20, maxLimit: 50 });
  const filter = {};
  const status = str(req.query.status);
  if (Application.STATUSES.includes(status)) filter.status = status;
  const [items, total] = await Promise.all([
    Application.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('volunteer', 'fullName email')
      .populate('opportunity', 'title startDate status')
      .populate('organization', 'name'),
    Application.countDocuments(filter),
  ]);
  ok(res, paginated(items, total, page, limit));
});

/** GET /api/admin/activity?page&limit */
exports.activity = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 20, maxLimit: 50 });
  const [items, total] = await Promise.all([
    ActivityLog.find().sort({ createdAt: -1 }).skip(skip).limit(limit).populate('actor', 'fullName email role'),
    ActivityLog.countDocuments(),
  ]);
  ok(res, paginated(items, total, page, limit));
});

/** GET /api/admin/messages?status&page&limit - contact-form inbox (+ per-status counts for the tabs). */
exports.listMessages = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req, { defaultLimit: 20, maxLimit: 50 });
  const filter = {};
  const status = str(req.query.status);
  if (ContactMessage.STATUSES.includes(status)) filter.status = status;
  const [items, total, grouped] = await Promise.all([
    ContactMessage.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('user', 'fullName email role'),
    ContactMessage.countDocuments(filter),
    ContactMessage.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const counts = { new: 0, read: 0, archived: 0 };
  for (const g of grouped) if (g._id in counts) counts[g._id] = g.n;
  ok(res, { ...paginated(items, total, page, limit), counts });
});

/** PATCH /api/admin/messages/:id { status } */
exports.updateMessage = asyncHandler(async (req, res) => {
  const msg = await ContactMessage.findById(req.params.id);
  if (!msg) throw ApiError.notFound('Message not found');
  msg.status = req.body.status;
  await msg.save();
  await msg.populate('user', 'fullName email role');
  ok(res, msg);
});

/** DELETE /api/admin/messages/:id */
exports.deleteMessage = asyncHandler(async (req, res) => {
  const msg = await ContactMessage.findById(req.params.id);
  if (!msg) throw ApiError.notFound('Message not found');
  await ContactMessage.deleteOne({ _id: msg._id });
  ok(res, { deleted: true });
});
