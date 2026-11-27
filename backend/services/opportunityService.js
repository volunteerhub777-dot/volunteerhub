'use strict';

const { Application, Opportunity } = require('../models');
const { notifyMany } = require('./notificationService');
const { T } = require('../utils/helpers');
const activity = require('./activityService');

/** Notifies the volunteers whose application is in one of `statuses`. Returns the number notified. */
async function notifyApplicants(opportunity, { statuses = ['pending', 'accepted'], title, message, type = 'application_status', link }) {
  const apps = await Application.find({ opportunity: opportunity._id, status: T({ $in: statuses }) }).select('volunteer').lean();
  return notifyMany(
    apps.map((a) => a.volunteer),
    { title, message, type, link: link === undefined ? `/opportunity-details.html?id=${opportunity._id}` : link }
  );
}

/**
 * Deletes an opportunity and its applications (applicants are notified).
 * VolunteerHours are intentionally KEPT: they carry an opportunitySnapshot so a
 * volunteer's history survives the deletion.
 */
async function deleteOpportunity(opportunity, actor, { silent = false } = {}) {
  if (!silent) {
    await notifyApplicants(opportunity, {
      title: 'Opportunity removed',
      message: `The opportunity "${opportunity.title}" was removed and your application has been withdrawn.`,
      link: '/my-applications.html',
    });
  }
  const { deletedCount } = await Application.deleteMany({ opportunity: opportunity._id });
  await Opportunity.deleteOne({ _id: opportunity._id });
  await activity.log(actor, 'opportunity.deleted', 'Opportunity', opportunity._id, `Opportunity "${opportunity.title}" was deleted`);
  return { applicationsDeleted: deletedCount };
}

module.exports = { notifyApplicants, deleteOpportunity };
