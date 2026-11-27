'use strict';

const { User, Organization, Opportunity, Application, Notification, VolunteerHours } = require('../models');
const { supabase, hasAdminApi } = require('../config/supabase');
const { releaseSpots } = require('./applicationService');
const { deleteOpportunity } = require('./opportunityService');
const activity = require('./activityService');

/**
 * Deletes a user and everything that hangs off it (business rule 9).
 *  - volunteer:    applications (freeing accepted spots), notifications, hours
 *  - organization: the organization and all its opportunities (applicants notified)
 *  - all:          the Supabase auth user too, when the secret key is configured
 */
async function deleteUserCascade(user, actor) {
  const summary = { applications: 0, opportunities: 0, supabaseDeleted: false };

  if (user.role === 'organization') {
    const org = await Organization.findOne({ owner: user._id });
    if (org) {
      const opps = await Opportunity.find({ organization: org._id });
      for (const opp of opps) {
        await deleteOpportunity(opp, actor);
        summary.opportunities += 1;
      }
      await Organization.deleteOne({ _id: org._id });
    }
  }

  // Applications the user made (volunteers; harmless no-op for other roles)
  const apps = await Application.find({ volunteer: user._id }).select('opportunity status').lean();
  const freed = new Map();
  for (const a of apps) {
    if (a.status === 'accepted') freed.set(String(a.opportunity), (freed.get(String(a.opportunity)) || 0) + 1);
  }
  for (const [oppId, n] of freed) await releaseSpots(oppId, n);
  if (apps.length) await Application.deleteMany({ volunteer: user._id });
  summary.applications = apps.length;

  await Notification.deleteMany({ user: user._id });
  await VolunteerHours.deleteMany({ volunteer: user._id });
  await User.deleteOne({ _id: user._id });

  if (hasAdminApi && user.supabaseId && !user.supabaseId.startsWith('seed-')) {
    try {
      const { error } = await supabase.auth.admin.deleteUser(user.supabaseId);
      if (error) console.warn('[auth] could not delete Supabase user:', error.message);
      else summary.supabaseDeleted = true;
    } catch (err) {
      console.warn('[auth] could not delete Supabase user:', err.message);
    }
  }

  await activity.log(actor || user._id, 'user.deleted', 'User', user._id, `User ${user.email} (${user.role}) was deleted`);
  return summary;
}

module.exports = { deleteUserCascade };
