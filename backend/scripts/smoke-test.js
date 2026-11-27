'use strict';

/**
 * Smoke test - `npm run test:smoke`
 * Exercises the business logic (services + models) directly, WITHOUT Supabase and without HTTP.
 * Runs against a throw-away database (volunteerhub_smoketest) that is dropped at the end,
 * so the seeded volunteerhub data is never touched.
 */

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/volunteerhub_smoketest';

const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../config/db');
const models = require('../models');
const appService = require('../services/applicationService');
const hoursService = require('../services/hoursService');
const { syncUser } = require('../services/authService');
const { deleteOpportunity } = require('../services/opportunityService');
const jobs = require('../services/jobs');
const sanitize = require('../middleware/sanitize');
const { T } = require('../utils/helpers');

const { User, Organization, Category, Opportunity, Application, VolunteerHours, Notification } = models;

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const future = (days) => new Date(Date.now() + days * DAY);
const past = (days) => new Date(Date.now() - days * DAY);

let passed = 0;
let failed = 0;
const check = (name, condition, extra) => {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name}${extra !== undefined ? ` -> ${JSON.stringify(extra)}` : ''}`);
  }
};
const rejectsWith = async (promise, code) => {
  try {
    await promise;
    return false;
  } catch (err) {
    return err.code === code;
  }
};
const section = (t) => console.log(`\n== ${t}`);

async function main() {
  await connectDB();
  await mongoose.connection.dropDatabase();
  for (const M of Object.values(models)) await M.syncIndexes();

  const cat = await Category.create({ name: 'Test Category', icon: 'T', color: '#112233' });
  let n = 0;
  const mkUser = (role = 'volunteer') => {
    n += 1;
    return User.create({ supabaseId: `t-${n}`, email: `user${n}@test.local`, fullName: `Test ${role} ${n}`, role });
  };
  const mkOrg = async () => {
    const owner = await mkUser('organization');
    const org = await Organization.create({ owner: owner._id, name: `Test Org ${n}`, verificationStatus: 'verified' });
    owner.organization = org._id;
    await owner.save();
    return { owner, org };
  };
  const mkOpp = (org, owner, o = {}) =>
    Opportunity.create({
      title: 'Smoke Test Opportunity',
      description: 'A description that is comfortably longer than twenty characters.',
      category: cat._id,
      organization: org._id,
      createdBy: owner._id,
      location: { type: 'onsite', city: 'Amman', country: 'Jordan' },
      startDate: future(5),
      endDate: future(6),
      durationHours: 4,
      volunteersNeeded: 3,
      ...o,
    });

  section('1. Duplicate applications');
  {
    const { owner, org } = await mkOrg();
    const opp = await mkOpp(org, owner);
    const vol = await mkUser();
    const first = await appService.apply({ volunteer: vol, opportunityId: opp._id, message: 'hello' });
    check('first application is pending with one history entry', first.status === 'pending' && first.statusHistory.length === 1);
    check('second application -> DUPLICATE_APPLICATION', await rejectsWith(appService.apply({ volunteer: vol, opportunityId: opp._id }), 'DUPLICATE_APPLICATION'));
    let dbCode;
    try {
      await Application.create({ volunteer: vol._id, opportunity: opp._id, organization: org._id });
    } catch (e) {
      dbCode = e.code;
    }
    check('unique index { volunteer, opportunity } rejects duplicates in the DB (E11000)', dbCode === 11000, dbCode);
    check('exactly one application stored', (await Application.countDocuments({ volunteer: vol._id, opportunity: opp._id })) === 1);
    check('organization owner was notified', (await Notification.countDocuments({ user: owner._id })) === 1);
  }

  section('2. Applying to full / closed / expired opportunities');
  {
    const { owner, org } = await mkOrg();
    const vol = await mkUser();
    const full = await mkOpp(org, owner, { volunteersNeeded: 1, acceptedCount: 1 });
    check('full -> OPPORTUNITY_FULL', await rejectsWith(appService.apply({ volunteer: vol, opportunityId: full._id }), 'OPPORTUNITY_FULL'));
    const closed = await mkOpp(org, owner, { status: 'closed' });
    check('closed -> OPPORTUNITY_CLOSED', await rejectsWith(appService.apply({ volunteer: vol, opportunityId: closed._id }), 'OPPORTUNITY_CLOSED'));
    const late = await mkOpp(org, owner, { applicationDeadline: new Date(Date.now() - HOUR), startDate: future(1), endDate: future(2) });
    check('deadline passed -> OPPORTUNITY_CLOSED', await rejectsWith(appService.apply({ volunteer: vol, opportunityId: late._id }), 'OPPORTUNITY_CLOSED'));
    check('organization user cannot apply -> FORBIDDEN', await rejectsWith(appService.apply({ volunteer: owner, opportunityId: late._id }), 'FORBIDDEN'));
    check('virtuals: isFull / spotsLeft / isAcceptingApplications', full.isFull === true && full.spotsLeft === 0 && closed.isAcceptingApplications === false);
  }

  section('3. Atomic accept respects capacity (concurrent)');
  {
    const { owner, org } = await mkOrg();
    const opp = await mkOpp(org, owner, { volunteersNeeded: 2 });
    const apps = [];
    for (let i = 0; i < 6; i += 1) apps.push(await appService.apply({ volunteer: await mkUser(), opportunityId: opp._id }));
    const results = await Promise.allSettled(apps.map((a) => appService.decide({ applicationId: a._id, status: 'accepted', actor: owner })));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const full = results.filter((r) => r.status === 'rejected' && r.reason.code === 'OPPORTUNITY_FULL').length;
    check('exactly 2 of 6 concurrent accepts succeed', ok === 2, { ok, full });
    check('the other 4 fail with OPPORTUNITY_FULL', full === 4);
    check('acceptedCount === 2', (await Opportunity.findById(opp._id)).acceptedCount === 2);
    check('accepted applications in DB === 2', (await Application.countDocuments({ opportunity: opp._id, status: 'accepted' })) === 2);

    const acceptedApp = await Application.findOne({ opportunity: opp._id, status: 'accepted' });
    await appService.decide({ applicationId: acceptedApp._id, status: 'rejected', actor: owner });
    check('rejecting an accepted application frees a spot', (await Opportunity.findById(opp._id)).acceptedCount === 1);
    const pendingApp = await Application.findOne({ opportunity: opp._id, status: 'pending' });
    await appService.decide({ applicationId: pendingApp._id, status: 'accepted', actor: owner });
    check('the freed spot can be re-used', (await Opportunity.findById(opp._id)).acceptedCount === 2);
    check('accepting an already accepted application -> CONFLICT', await rejectsWith(appService.decide({ applicationId: pendingApp._id, status: 'accepted', actor: owner }), 'CONFLICT'));

    const other = await mkOrg();
    check('another organization cannot decide -> FORBIDDEN', await rejectsWith(appService.decide({ applicationId: pendingApp._id, status: 'rejected', actor: other.owner }), 'FORBIDDEN'));
    const admin = await mkUser('admin');
    check('an admin can decide', (await appService.decide({ applicationId: pendingApp._id, status: 'rejected', actor: admin })).status === 'rejected');

    const zero = await mkOpp(org, owner);
    check('decrement at 0 is a no-op (never negative)', (await appService.adjustAccepted(zero._id, -1)) === null && (await Opportunity.findById(zero._id)).acceptedCount === 0);
    const hist = (await Application.findById(acceptedApp._id)).statusHistory.map((h) => h.status);
    check('statusHistory records every transition', JSON.stringify(hist) === JSON.stringify(['pending', 'accepted', 'rejected']), hist);
  }

  section('4. Cancel + re-apply');
  {
    const { owner, org } = await mkOrg();
    const opp = await mkOpp(org, owner, { volunteersNeeded: 2 });
    const vol = await mkUser();
    const stranger = await mkUser();
    const a = await appService.apply({ volunteer: vol, opportunityId: opp._id });
    await appService.decide({ applicationId: a._id, status: 'accepted', actor: owner });
    check('someone else cannot cancel -> FORBIDDEN', await rejectsWith(appService.cancel({ applicationId: a._id, user: stranger }), 'FORBIDDEN'));
    const cancelled = await appService.cancel({ applicationId: a._id, user: vol });
    check('accepted application can be cancelled and frees the spot', cancelled.status === 'cancelled' && (await Opportunity.findById(opp._id)).acceptedCount === 0);
    check('cancelling twice -> CONFLICT', await rejectsWith(appService.cancel({ applicationId: a._id, user: vol }), 'CONFLICT'));
    const again = await appService.apply({ volunteer: vol, opportunityId: opp._id, message: 'back again' });
    check('re-apply after cancel reuses the same document', String(again._id) === String(a._id) && again.status === 'pending' && again.statusHistory.length === 4, again.statusHistory.length);
    check('still exactly one application document', (await Application.countDocuments({ volunteer: vol._id, opportunity: opp._id })) === 1);

    const started = await mkOpp(org, owner, { startDate: new Date(Date.now() - HOUR), endDate: future(1) });
    const sApp = await Application.create({ volunteer: vol._id, opportunity: started._id, organization: org._id, status: 'pending' });
    check('cannot cancel after the event started -> CONFLICT', await rejectsWith(appService.cancel({ applicationId: sApp._id, user: vol }), 'CONFLICT'));
    const rejected = await appService.apply({ volunteer: stranger, opportunityId: opp._id });
    await appService.decide({ applicationId: rejected._id, status: 'rejected', actor: owner });
    check('re-applying after a rejection is a duplicate', await rejectsWith(appService.apply({ volunteer: stranger, opportunityId: opp._id }), 'DUPLICATE_APPLICATION'));
  }

  section('5. Volunteer hours + totalHours recompute');
  {
    const { owner, org } = await mkOrg();
    const opp = await mkOpp(org, owner, { startDate: past(3), endDate: past(1) });
    const vol = await mkUser();
    const a = await Application.create({ volunteer: vol._id, opportunity: opp._id, organization: org._id, status: 'accepted' });
    const day = (d) => past(d).toISOString();
    const total = async () => (await User.findById(vol._id)).totalHours;

    const r1 = await hoursService.recordHours({ actor: owner, applicationId: a._id, date: day(3), hours: 4, attendanceStatus: 'present' });
    check('present hours recorded with snapshot', r1.hours === 4 && r1.opportunitySnapshot.title === opp.title && r1.opportunitySnapshot.categoryName === 'Test Category');
    check('totalHours = 4', (await total()) === 4);
    await hoursService.recordHours({ actor: owner, applicationId: a._id, date: day(2), hours: 3, attendanceStatus: 'late' });
    check('late counts: totalHours = 7', (await total()) === 7);
    const r3 = await hoursService.recordHours({ actor: owner, applicationId: a._id, date: day(1), hours: 5, attendanceStatus: 'absent' });
    check('absent stores 0 hours and does not count', r3.hours === 0 && (await total()) === 7);
    check('same application + date twice -> CONFLICT', await rejectsWith(hoursService.recordHours({ actor: owner, applicationId: a._id, date: day(3), hours: 2 }), 'CONFLICT'));
    check('future date rejected', await rejectsWith(hoursService.recordHours({ actor: owner, applicationId: a._id, date: future(1).toISOString(), hours: 2 }), 'VALIDATION_ERROR'));
    check('date outside the opportunity window rejected', await rejectsWith(hoursService.recordHours({ actor: owner, applicationId: a._id, date: day(20), hours: 2 }), 'VALIDATION_ERROR'));
    const other = await mkOrg();
    check('another organization -> FORBIDDEN', await rejectsWith(hoursService.recordHours({ actor: other.owner, applicationId: a._id, date: day(3), hours: 1 }), 'FORBIDDEN'));
    const pending = await Application.create({ volunteer: (await mkUser())._id, opportunity: opp._id, organization: org._id, status: 'pending' });
    check('non-accepted application -> CONFLICT', await rejectsWith(hoursService.recordHours({ actor: owner, applicationId: pending._id, date: day(3), hours: 1 }), 'CONFLICT'));

    await hoursService.updateHours({ actor: owner, id: r3._id, attendanceStatus: 'present', hours: 2 });
    check('update absent -> present recomputes totalHours = 9', (await total()) === 9);
    await hoursService.deleteHours({ actor: owner, id: r1._id });
    check('delete recomputes totalHours = 5', (await total()) === 5);
    check('recomputeTotalHours is idempotent', (await hoursService.recomputeTotalHours(vol._id)) === 5);

    section('6. Deleting an opportunity keeps hours, removes applications');
    await deleteOpportunity(await Opportunity.findById(opp._id), owner);
    check('applications removed', (await Application.countDocuments({ opportunity: opp._id })) === 0);
    check('VolunteerHours kept (snapshot survives)', (await VolunteerHours.countDocuments({ volunteer: vol._id })) === 2);
    check('totalHours unchanged', (await total()) === 5);
  }

  section('7. Profile sync (role from metadata only)');
  {
    const base = { email_confirmed_at: new Date().toISOString() };
    const sneaky = await syncUser({ ...base, id: 'uuid-1', email: 'Sneaky@Test.local', user_metadata: { full_name: 'Sneaky', account_type: 'admin' } });
    check('account_type "admin" is ignored -> volunteer', sneaky.user.role === 'volunteer' && sneaky.created === true);
    check('email lower-cased', sneaky.user.email === 'sneaky@test.local');
    const meta = { full_name: 'Jane Doe', account_type: 'organization', organization_name: 'Helping Hands', organization_city: 'Irbid', organization_country: 'Jordan' };
    const orgSync = await syncUser({ ...base, id: 'uuid-2', email: 'ngo@test.local', user_metadata: meta });
    check('organization account creates an Organization from metadata', orgSync.organization?.name === 'Helping Hands' && orgSync.organization.location.city === 'Irbid');
    check('user.organization linked', String(orgSync.user.organization) === String(orgSync.organization._id));
    const again = await syncUser({ ...base, id: 'uuid-2', email: 'ngo@test.local', user_metadata: { account_type: 'volunteer' } });
    check('sync is idempotent', again.created === false && again.user.role === 'organization' && (await Organization.countDocuments({ owner: orgSync.user._id })) === 1);
    await User.create({ supabaseId: 'seed-demo', email: 'seeded@test.local', fullName: 'Seeded Person', totalHours: 12 });
    const linked = await syncUser({ ...base, id: 'real-uuid', email: 'seeded@test.local', user_metadata: {} });
    check('seed- profile with the same email is linked, not duplicated', linked.created === false && linked.user.supabaseId === 'real-uuid' && linked.user.totalHours === 12 && (await User.countDocuments({ email: 'seeded@test.local' })) === 1);
    await User.create({ supabaseId: 'other-real-id', email: 'taken@test.local', fullName: 'Taken Person' });
    check('email linked to a different real account -> CONFLICT', await rejectsWith(syncUser({ ...base, id: 'uuid-3', email: 'taken@test.local', user_metadata: {} }), 'CONFLICT'));
  }

  section('8. Hourly jobs');
  {
    const { owner, org } = await mkOrg();
    const soon = await mkOpp(org, owner, { startDate: new Date(Date.now() + 10 * HOUR), endDate: new Date(Date.now() + 14 * HOUR) });
    const vol = await mkUser();
    await Application.create({ volunteer: vol._id, opportunity: soon._id, organization: org._id, status: 'accepted' });
    await Application.create({ volunteer: (await mkUser())._id, opportunity: soon._id, organization: org._id, status: 'pending' });
    check('reminder sent once to accepted volunteers', (await jobs.sendEventReminders()) === 1);
    check('reminder not sent twice (reminderSent flag)', (await jobs.sendEventReminders()) === 0);
    check('reminder notification exists', (await Notification.countDocuments({ user: vol._id, type: 'event_reminder' })) === 1);
    const ended = await Opportunity.create({
      title: 'Already finished event', description: 'This event ended yesterday for the job test.', category: cat._id, organization: org._id,
      startDate: past(3), endDate: past(2), volunteersNeeded: 5, status: 'open',
    });
    check('ended open opportunities become completed', (await jobs.completeEndedOpportunities()) >= 1 && (await Opportunity.findById(ended._id)).status === 'completed');
  }

  section('9. Sanitising / operator injection');
  {
    const body = { name: 'ok', $where: 'x', nested: { 'a.b': 1, $ne: 1, fine: true }, list: [{ $gt: 1, keep: 1 }] };
    sanitize({ body }, {}, () => {});
    check('sanitize strips $keys and dotted keys recursively', !('$where' in body) && !('a.b' in body.nested) && !('$ne' in body.nested) && body.nested.fine === true && body.list[0].keep === 1 && !('$gt' in body.list[0]), body);
    let injected;
    try {
      injected = (await Opportunity.find({ title: { $ne: 'zzz' } })).length;
    } catch (err) {
      injected = err.name; // rewritten to $eq on an object -> CastError: the operator never reaches MongoDB
    }
    check('sanitizeFilter neutralises untrusted {$ne} (no match / cast error, never "all docs")', injected === 0 || injected === 'CastError', injected);
    check('mongoose.trusted() still allows server-built operators', (await Opportunity.find({ title: T({ $ne: 'zzz' }) })).length > 0);
  }

  await mongoose.connection.dropDatabase();
  await disconnectDB();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch(async (err) => {
  console.error('smoke test crashed:', err);
  try {
    await mongoose.connection.dropDatabase();
    await disconnectDB();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
