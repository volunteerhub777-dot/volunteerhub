'use strict';

const { User, Application, Opportunity, VolunteerHours } = require('../models');
const ApiError = require('../utils/ApiError');
const { T, toId } = require('../utils/helpers');
const { assertCanManageOrg } = require('./permissions');
const { notify } = require('./notificationService');
const activity = require('./activityService');

const DAY = 24 * 60 * 60 * 1000;
const startOfUtcDay = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Recomputes the denormalised User.totalHours cache from the source of truth
 * (VolunteerHours). Only `present` and `late` records count.
 */
async function recomputeTotalHours(userId) {
  const [row] = await VolunteerHours.aggregate([
    { $match: { volunteer: toId(userId), attendanceStatus: { $in: VolunteerHours.COUNTED } } },
    { $group: { _id: null, total: { $sum: '$hours' } } },
  ]);
  const total = Math.round((row ? row.total : 0) * 100) / 100;
  await User.updateOne({ _id: userId }, { $set: { totalHours: total } });
  return total;
}

/** Throws unless `date` (already normalised to a UTC day) is allowed for the opportunity. */
function assertDateAllowed(day, opportunity) {
  if (day.getTime() > Date.now()) {
    throw ApiError.badRequest('Hours cannot be recorded for a future date', [{ field: 'date', message: 'Date cannot be in the future' }]);
  }
  if (opportunity) {
    const lower = startOfUtcDay(new Date(opportunity.startDate)).getTime() - DAY;
    const upper = startOfUtcDay(new Date(opportunity.endDate)).getTime() + DAY;
    if (day.getTime() < lower || day.getTime() > upper) {
      throw ApiError.badRequest('Date must be within the opportunity dates (1 day tolerance)', [
        { field: 'date', message: 'Date must be within the opportunity dates (1 day tolerance)' },
      ]);
    }
  }
}

function normalizeAttendance(attendanceStatus, hours) {
  const status = attendanceStatus || 'present';
  if (!VolunteerHours.COUNTED.includes(status)) return { status, hours: 0 };
  if (!(hours > 0)) {
    throw ApiError.badRequest('Hours must be greater than 0 for present or late attendance', [
      { field: 'hours', message: 'Hours must be greater than 0 for present or late attendance' },
    ]);
  }
  return { status, hours };
}

function parseDay(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) {
    throw ApiError.badRequest('Invalid date', [{ field: 'date', message: 'Invalid date' }]);
  }
  return startOfUtcDay(d);
}

/** Records attendance/hours for an accepted application. */
async function recordHours({ actor, applicationId, date, hours, attendanceStatus, notes }) {
  const application = await Application.findById(applicationId);
  if (!application) throw ApiError.notFound('Application not found');
  assertCanManageOrg(actor, application.organization);
  if (application.status !== 'accepted') {
    throw ApiError.conflict('Hours can only be recorded for accepted applications');
  }
  const opportunity = await Opportunity.findById(application.opportunity)
    .populate('organization', 'name')
    .populate('category', 'name');
  if (!opportunity) throw ApiError.notFound('Opportunity not found');

  const day = parseDay(date);
  assertDateAllowed(day, opportunity);
  const att = normalizeAttendance(attendanceStatus, Number(hours));

  let record;
  try {
    record = await VolunteerHours.create({
      volunteer: application.volunteer,
      opportunity: opportunity._id,
      organization: application.organization,
      application: application._id,
      opportunitySnapshot: {
        title: opportunity.title,
        organizationName: opportunity.organization?.name,
        categoryName: opportunity.category?.name,
      },
      date: day,
      hours: att.hours,
      attendanceStatus: att.status,
      notes,
      recordedBy: actor._id,
    });
  } catch (err) {
    if (err && err.code === 11000) throw ApiError.conflict('Hours are already recorded for this application on that date');
    throw err;
  }

  await recomputeTotalHours(application.volunteer);
  await notify(application.volunteer, {
    title: 'Volunteer hours recorded',
    message: `${att.hours} hour(s) (${att.status}) were recorded for "${opportunity.title}".`,
    type: 'system',
    link: '/volunteer-dashboard.html',
  });
  await activity.log(actor, 'hours.recorded', 'VolunteerHours', record._id, `Recorded ${att.hours}h (${att.status}) for "${opportunity.title}"`);
  return record;
}

/** Updates date / hours / attendanceStatus / notes of an existing record. */
async function updateHours({ actor, id, date, hours, attendanceStatus, notes }) {
  const record = await VolunteerHours.findById(id);
  if (!record) throw ApiError.notFound('Hours record not found');
  assertCanManageOrg(actor, record.organization);

  const opportunity = record.opportunity ? await Opportunity.findById(record.opportunity) : null;
  if (date !== undefined) {
    const day = parseDay(date);
    assertDateAllowed(day, opportunity);
    record.date = day;
  }
  const nextStatus = attendanceStatus !== undefined ? attendanceStatus : record.attendanceStatus;
  const nextHours = hours !== undefined ? Number(hours) : record.hours;
  const att = normalizeAttendance(nextStatus, nextHours);
  record.attendanceStatus = att.status;
  record.hours = att.hours;
  if (notes !== undefined) record.notes = notes;

  try {
    await record.save();
  } catch (err) {
    if (err && err.code === 11000) throw ApiError.conflict('Hours are already recorded for this application on that date');
    throw err;
  }
  await recomputeTotalHours(record.volunteer);
  await activity.log(actor, 'hours.updated', 'VolunteerHours', record._id, `Updated hours record for "${record.opportunitySnapshot?.title || 'an opportunity'}"`);
  return record;
}

async function deleteHours({ actor, id }) {
  const record = await VolunteerHours.findById(id);
  if (!record) throw ApiError.notFound('Hours record not found');
  assertCanManageOrg(actor, record.organization);
  await record.deleteOne();
  await recomputeTotalHours(record.volunteer);
  await activity.log(actor, 'hours.deleted', 'VolunteerHours', record._id, `Deleted hours record for "${record.opportunitySnapshot?.title || 'an opportunity'}"`);
  return record;
}

module.exports = { recomputeTotalHours, recordHours, updateHours, deleteHours, startOfUtcDay, T };
