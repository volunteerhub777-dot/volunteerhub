'use strict';

const { User, Application, Opportunity, Notification, VolunteerHours } = require('../models');
const ApiError = require('../utils/ApiError');
const { T, pick, sameId, normalizeTags, toId } = require('../utils/helpers');
const { ok } = require('../utils/response');
const asyncHandler = require('../utils/asyncHandler');
const { oppPopulate } = require('../utils/populate');
const { deleteUserCascade } = require('../services/userService');

const PROFILE_FIELDS = ['fullName', 'phone', 'bio', 'location', 'skills', 'interests', 'availability', 'avatarUrl'];

/** PUT /api/users/me - whitelist only; never role / status / email. */
exports.updateMe = asyncHandler(async (req, res) => {
  const data = pick(req.body, PROFILE_FIELDS);
  const user = await User.findById(req.user._id);
  if (data.location !== undefined) {
    const loc = data.location || {};
    user.set('location.city', typeof loc.city === 'string' ? loc.city : undefined);
    user.set('location.country', typeof loc.country === 'string' ? loc.country : undefined);
    delete data.location;
  }
  if (data.skills !== undefined) data.skills = normalizeTags(data.skills, 20);
  if (data.interests !== undefined) data.interests = normalizeTags(data.interests, 20, 60);
  if (data.availability === '') data.availability = undefined;
  user.set(data);
  await user.save();
  ok(res, user);
});

/** DELETE /api/users/me - delete own account (business rule 9). */
exports.deleteMe = asyncHandler(async (req, res) => {
  if (req.user.role === 'admin') {
    throw ApiError.forbidden('Administrator accounts cannot be deleted from here.');
  }
  const summary = await deleteUserCascade(req.user, req.user);
  ok(res, { deleted: true, ...summary });
});

async function hoursSummary(volunteerId, organizationId) {
  const match = { volunteer: toId(volunteerId), attendanceStatus: { $in: VolunteerHours.COUNTED } };
  if (organizationId) match.organization = toId(organizationId);
  const [byCategory, totalRow, entries] = await Promise.all([
    VolunteerHours.aggregate([
      { $match: match },
      { $group: { _id: '$opportunitySnapshot.categoryName', hours: { $sum: '$hours' } } },
      { $sort: { hours: -1 } },
    ]),
    VolunteerHours.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: '$hours' } } }]),
    VolunteerHours.countDocuments({ volunteer: volunteerId, ...(organizationId ? { organization: organizationId } : {}) }),
  ]);
  return {
    totalHours: totalRow[0]?.total || 0,
    entries,
    byCategory: byCategory.map((r) => ({ name: r._id || 'Other', hours: r.hours })),
  };
}

/**
 * Achievements are derived from real data on every request (nothing is stored, so they can never drift):
 * hours come from the cached User.totalHours, "categories" from counted hour records, "attended" from
 * distinct applications with a 'present' record.
 */
async function buildAchievements(user, completedEvents) {
  const [summary, attended] = await Promise.all([
    hoursSummary(user._id),
    VolunteerHours.distinct('application', { volunteer: user._id, attendanceStatus: 'present', application: T({ $ne: null }) }),
  ]);
  const hours = user.totalHours || 0;
  const defs = [
    { key: 'first-step', title: 'First Step', description: 'Complete your first volunteering event.', value: completedEvents, target: 1 },
    { key: 'helping-hand', title: 'Helping Hand', description: 'Give 10 hours of your time.', value: hours, target: 10 },
    { key: 'dedicated', title: 'Dedicated', description: 'Give 25 hours of your time.', value: hours, target: 25 },
    { key: 'champion', title: 'Champion', description: 'Give 50 hours of your time.', value: hours, target: 50 },
    { key: 'explorer', title: 'Explorer', description: 'Volunteer in 3 different categories.', value: summary.byCategory.length, target: 3 },
    { key: 'reliable', title: 'Reliable', description: 'Be present at 5 events.', value: attended.length, target: 5 },
  ];
  return defs.map((d) => ({
    key: d.key,
    title: d.title,
    description: d.description,
    earned: d.value >= d.target,
    progress: Math.min(d.value, d.target),
    target: d.target,
  }));
}

/** GET /api/users/:id - volunteer profile (self, admin, or an organization the volunteer applied to). */
exports.getById = asyncHandler(async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) throw ApiError.notFound('User not found');

  const isSelf = sameId(target._id, req.user._id);
  const isAdmin = req.user.role === 'admin';
  if (!isSelf && !isAdmin) {
    const allowed =
      req.user.role === 'organization' &&
      req.user.organization &&
      target.role === 'volunteer' &&
      (await Application.exists({ volunteer: target._id, organization: req.user.organization }));
    if (!allowed) throw ApiError.forbidden('You are not allowed to view this profile.');
  }
  // Organizations only see the public part of a volunteer profile (no status / supabaseId).
  const json = target.toJSON();
  const user = isSelf || isAdmin
    ? json
    : pick(json, ['_id', 'fullName', 'email', 'phone', 'bio', 'location', 'skills', 'interests', 'availability', 'avatarUrl', 'totalHours', 'role', 'createdAt']);
  ok(res, { user, hoursSummary: await hoursSummary(target._id) });
});

/** GET /api/users/me/dashboard (volunteer) */
exports.dashboard = asyncHandler(async (req, res) => {
  const user = req.user;
  const now = new Date();

  const myApps = await Application.find({ volunteer: user._id })
    .sort({ createdAt: -1 })
    .populate({ path: 'opportunity', populate: oppPopulate });
  const live = myApps.filter((a) => a.opportunity);

  const active = live.filter((a) => ['pending', 'accepted'].includes(a.status) && new Date(a.opportunity.endDate) >= now);
  const accepted = live.filter((a) => a.status === 'accepted');
  const upcoming = accepted
    .filter((a) => new Date(a.opportunity.startDate) >= now)
    .sort((a, b) => new Date(a.opportunity.startDate) - new Date(b.opportunity.startDate));
  const completedEvents = accepted.filter((a) => new Date(a.opportunity.endDate) < now).length;

  // --- Recommendations: score open, upcoming, not-full opportunities the user has not applied to
  const appliedIds = myApps.map((a) => a.opportunity?._id || a.opportunity);
  const candidates = await Opportunity.find({
    status: 'open',
    endDate: T({ $gte: now }),
    startDate: T({ $gte: now }),
    _id: T({ $nin: appliedIds }),
  })
    .sort({ startDate: 1 })
    .limit(80)
    .populate(oppPopulate);

  const skills = new Set(user.skills || []);
  const interests = new Set((user.interests || []).map((s) => s.toLowerCase()));
  const city = (user.location?.city || '').toLowerCase();
  const scored = candidates
    .filter((o) => !o.isFull)
    .map((o) => {
      let score = 0;
      for (const s of o.requiredSkills) if (skills.has(s)) score += 2;
      const cat = o.category;
      if (cat && (interests.has((cat.slug || '').toLowerCase()) || interests.has((cat.name || '').toLowerCase()))) score += 3;
      if (city && (o.location?.city || '').toLowerCase() === city) score += 1;
      if (o.isFeatured) score += 0.5;
      return { o, score };
    });
  const matching = scored.filter((s) => s.score > 0 || !(skills.size || interests.size));
  const pool = matching.length >= 6 ? matching : scored; // top up with soonest events when few match
  pool.sort((a, b) => b.score - a.score || new Date(a.o.startDate) - new Date(b.o.startDate));
  const recommended = pool.slice(0, 6).map((s) => s.o);

  const notifications = await Notification.find({ user: user._id }).sort({ createdAt: -1 }).limit(5);

  const achievements = await buildAchievements(user, completedEvents);

  ok(res, {
    user,
    stats: {
      totalHours: user.totalHours || 0,
      eventsJoined: accepted.length,
      activeApplications: active.length,
      upcomingEvents: upcoming.length,
      completedEvents,
    },
    recommended,
    applications: active.slice(0, 5),
    upcoming: upcoming.slice(0, 10),
    notifications,
    achievements,
  });
});

/** GET /api/users/me/history (volunteer) */
exports.history = asyncHandler(async (req, res) => {
  const user = req.user;
  const now = new Date();
  const [hours, summary, accepted] = await Promise.all([
    VolunteerHours.find({ volunteer: user._id }).sort({ date: -1 }).limit(500),
    hoursSummary(user._id),
    Application.find({ volunteer: user._id, status: 'accepted' }).populate({ path: 'opportunity', populate: oppPopulate }),
  ]);
  const pastEvents = accepted
    .filter((a) => a.opportunity && new Date(a.opportunity.endDate) < now)
    .sort((a, b) => new Date(b.opportunity.endDate) - new Date(a.opportunity.endDate));
  ok(res, { hours, totalHours: user.totalHours || 0, byCategory: summary.byCategory, pastEvents });
});
