'use strict';

/**
 * Application business logic (kept out of the controllers so it can be unit-tested
 * without HTTP/Supabase - see scripts/smoke-test.js).
 *
 * CONCURRENCY MODEL
 *  - Duplicate applications are stopped by the UNIQUE { volunteer, opportunity } index.
 *  - Capacity is enforced by ONE atomic update on the opportunity document:
 *        findOneAndUpdate({ _id, $expr: { $lt: ['$acceptedCount', '$volunteersNeeded'] } },
 *                         { $inc: { acceptedCount: 1 } })
 *    MongoDB applies filter+update atomically on a single document, so two
 *    organizers accepting at the same instant can never over-fill an event.
 */

const { Application, Opportunity, Organization, User } = require('../models');
const ApiError = require('../utils/ApiError');
const { T, sameId, toId } = require('../utils/helpers');
const { assertCanManageOrg } = require('./permissions');
const { notify } = require('./notificationService');
const activity = require('./activityService');

/** Atomically +1 (only while spots remain) or -1 (never below 0). Returns the updated opportunity or null. */
async function adjustAccepted(opportunityId, delta) {
  if (delta > 0) {
    return Opportunity.findOneAndUpdate(
      { _id: opportunityId, $expr: T({ $lt: ['$acceptedCount', '$volunteersNeeded'] }) },
      { $inc: { acceptedCount: 1 } },
      { returnDocument: 'after' }
    );
  }
  return Opportunity.findOneAndUpdate(
    { _id: opportunityId, acceptedCount: T({ $gt: 0 }) },
    { $inc: { acceptedCount: -1 } },
    { returnDocument: 'after' }
  );
}

/** Decrement by `n` clamped at 0 (used when many accepted applications disappear at once). */
async function releaseSpots(opportunityId, n) {
  if (!n) return;
  // Aggregation-pipeline update (Mongoose 9 requires the explicit updatePipeline opt-in).
  await Opportunity.updateOne(
    { _id: opportunityId },
    [{ $set: { acceptedCount: { $max: [0, { $subtract: ['$acceptedCount', n] }] } } }],
    { updatePipeline: true }
  );
}

async function orgOwnerId(organizationId) {
  const org = await Organization.findById(organizationId).select('owner');
  return org ? org.owner : null;
}

/** Volunteer applies to an opportunity. */
async function apply({ volunteer, opportunityId, message }) {
  if (!volunteer || volunteer.role !== 'volunteer') {
    throw ApiError.forbidden('Only volunteers can apply to opportunities.');
  }
  const opp = await Opportunity.findById(opportunityId);
  if (!opp) throw ApiError.notFound('Opportunity not found');

  if (opp.status !== 'open') {
    throw ApiError.conflict('This opportunity is not open for applications.', 'OPPORTUNITY_CLOSED');
  }
  const cutoff = opp.applicationDeadline || opp.startDate;
  if (Date.now() >= new Date(cutoff).getTime()) {
    throw ApiError.conflict('The application deadline for this opportunity has passed.', 'OPPORTUNITY_CLOSED');
  }
  if (opp.isFull) {
    throw ApiError.conflict('This opportunity has no spots left.', 'OPPORTUNITY_FULL');
  }

  const now = new Date();
  const historyEntry = { status: 'pending', changedAt: now, changedBy: volunteer._id, note: 'Application submitted' };
  let application;

  const existing = await Application.findOne({ volunteer: volunteer._id, opportunity: opp._id });
  if (existing) {
    if (existing.status !== 'cancelled') {
      throw ApiError.conflict('You have already applied to this opportunity.', 'DUPLICATE_APPLICATION');
    }
    // Re-apply after cancelling: reuse the same document (the unique index allows only one).
    const $set = { status: 'pending', appliedAt: now, reminderSent: false };
    if (message !== undefined) $set.message = message;
    application = await Application.findOneAndUpdate(
      { _id: existing._id, status: 'cancelled' },
      { $set, $unset: { decidedAt: 1 }, $push: { statusHistory: { ...historyEntry, note: 'Re-applied after cancelling' } } },
      { returnDocument: 'after' }
    );
    if (!application) throw ApiError.conflict('You have already applied to this opportunity.', 'DUPLICATE_APPLICATION');
  } else {
    try {
      application = await Application.create({
        volunteer: volunteer._id,
        opportunity: opp._id,
        organization: opp.organization,
        message,
        status: 'pending',
        statusHistory: [historyEntry],
        appliedAt: now,
      });
    } catch (err) {
      if (err && err.code === 11000) {
        throw ApiError.conflict('You have already applied to this opportunity.', 'DUPLICATE_APPLICATION');
      }
      throw err;
    }
  }

  const ownerId = await orgOwnerId(opp.organization);
  await notify(ownerId, {
    title: 'New application received',
    message: `${volunteer.fullName} applied to "${opp.title}".`,
    type: 'application_status',
    link: `/manage-applications.html?opportunity=${opp._id}`,
  });
  await activity.log(volunteer, 'application.created', 'Application', application._id, `${volunteer.fullName} applied to "${opp.title}"`);
  return application;
}

/** Organization/admin accepts or rejects an application. */
async function decide({ applicationId, status, actor, note }) {
  if (!['accepted', 'rejected'].includes(status)) {
    throw ApiError.badRequest('Status must be accepted or rejected', [{ field: 'status', message: 'Must be accepted or rejected' }]);
  }
  const application = await Application.findById(applicationId);
  if (!application) throw ApiError.notFound('Application not found');
  assertCanManageOrg(actor, application.organization);

  const opp = await Opportunity.findById(application.opportunity);
  if (!opp) throw ApiError.notFound('Opportunity not found');

  const previous = application.status;
  if (previous === 'cancelled') throw ApiError.conflict('Cancelled applications cannot be changed.');
  if (previous === status) throw ApiError.conflict(`This application is already ${status}.`);

  if (status === 'accepted') {
    if (!['open', 'closed'].includes(opp.status)) {
      throw ApiError.conflict('This opportunity is no longer active.', 'OPPORTUNITY_CLOSED');
    }
    const updatedOpp = await adjustAccepted(opp._id, +1);
    if (!updatedOpp) throw ApiError.conflict('This opportunity is already full.', 'OPPORTUNITY_FULL');
  }

  const now = new Date();
  const updated = await Application.findOneAndUpdate(
    { _id: application._id, status: previous },
    {
      $set: { status, decidedAt: now },
      $push: { statusHistory: { status, changedAt: now, changedBy: actor._id, note } },
    },
    { returnDocument: 'after' }
  );
  if (!updated) {
    // Lost a race with another change: undo the reservation we just made.
    if (status === 'accepted') await adjustAccepted(opp._id, -1);
    throw ApiError.conflict('This application was just changed by someone else. Please reload.');
  }
  if (previous === 'accepted' && status === 'rejected') await adjustAccepted(opp._id, -1);

  await notify(application.volunteer, {
    title: status === 'accepted' ? 'Application accepted' : 'Application update',
    message:
      status === 'accepted'
        ? `Good news! Your application for "${opp.title}" was accepted.`
        : `Your application for "${opp.title}" was not accepted this time.${note ? ` Note: ${note}` : ''}`,
    type: 'application_status',
    link: `/opportunity-details.html?id=${opp._id}`,
  });
  await activity.log(actor, `application.${status}`, 'Application', application._id, `Application for "${opp.title}" was ${status}`);
  return updated;
}

/** Volunteer cancels their own pending/accepted application before the event starts. */
async function cancel({ applicationId, user }) {
  const application = await Application.findById(applicationId);
  if (!application) throw ApiError.notFound('Application not found');
  if (!sameId(application.volunteer, user._id)) {
    throw ApiError.forbidden('You can only cancel your own applications.');
  }
  const previous = application.status;
  if (!['pending', 'accepted'].includes(previous)) {
    throw ApiError.conflict('Only pending or accepted applications can be cancelled.');
  }
  const opp = await Opportunity.findById(application.opportunity);
  if (opp && new Date(opp.startDate).getTime() <= Date.now()) {
    throw ApiError.conflict('This event has already started and can no longer be cancelled.');
  }

  const now = new Date();
  const updated = await Application.findOneAndUpdate(
    { _id: application._id, status: previous },
    {
      $set: { status: 'cancelled', decidedAt: now },
      $push: { statusHistory: { status: 'cancelled', changedAt: now, changedBy: user._id, note: 'Cancelled by volunteer' } },
    },
    { returnDocument: 'after' }
  );
  if (!updated) throw ApiError.conflict('This application was just changed. Please reload.');
  if (previous === 'accepted' && opp) await adjustAccepted(opp._id, -1);

  if (opp) {
    await notify(await orgOwnerId(application.organization), {
      title: 'Application cancelled',
      message: `${user.fullName} cancelled their ${previous} application for "${opp.title}".`,
      type: 'application_status',
      link: `/manage-applications.html?opportunity=${opp._id}`,
    });
    await activity.log(user, 'application.cancelled', 'Application', application._id, `${user.fullName} cancelled their application for "${opp.title}"`);
  }
  return updated;
}

/** Per-status application counts for a set of opportunities -> Map(oppId -> {pending,accepted,rejected,cancelled}). */
async function countsByOpportunity(opportunityIds) {
  const rows = await Application.aggregate([
    { $match: { opportunity: { $in: opportunityIds.map(toId) } } },
    { $group: { _id: { opportunity: '$opportunity', status: '$status' }, n: { $sum: 1 } } },
  ]);
  const map = new Map();
  for (const id of opportunityIds) map.set(String(id), { pending: 0, accepted: 0, rejected: 0, cancelled: 0 });
  for (const r of rows) {
    const bucket = map.get(String(r._id.opportunity));
    if (bucket) bucket[r._id.status] = r.n;
  }
  return map;
}

module.exports = { apply, decide, cancel, adjustAccepted, releaseSpots, countsByOpportunity, orgOwnerId, User };
