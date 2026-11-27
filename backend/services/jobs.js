'use strict';

const { Opportunity, Application } = require('../models');
const { notify } = require('./notificationService');
const { T } = require('../utils/helpers');

const HOUR = 60 * 60 * 1000;
let timer = null;
let running = false;

/** Reminds accepted volunteers about events starting within the next 24h (once, via reminderSent). */
async function sendEventReminders(now = new Date()) {
  const soon = new Date(now.getTime() + 24 * HOUR);
  const opps = await Opportunity.find({
    status: 'open',
    startDate: T({ $gt: now, $lte: soon }),
  }).select('title startDate');
  let sent = 0;
  for (const opp of opps) {
    const apps = await Application.find({ opportunity: opp._id, status: 'accepted', reminderSent: false }).select('volunteer');
    for (const app of apps) {
      // Claim the reminder atomically so overlapping runs never notify twice.
      const claimed = await Application.findOneAndUpdate(
        { _id: app._id, reminderSent: false },
        { $set: { reminderSent: true } }
      );
      if (!claimed) continue;
      await notify(app.volunteer, {
        title: 'Event reminder',
        message: `"${opp.title}" starts on ${opp.startDate.toUTCString()}. Don't forget!`,
        type: 'event_reminder',
        link: `/opportunity-details.html?id=${opp._id}`,
      });
      sent += 1;
    }
  }
  return sent;
}

/** Marks open opportunities whose endDate has passed as completed. */
async function completeEndedOpportunities(now = new Date()) {
  const res = await Opportunity.updateMany(
    { status: 'open', endDate: T({ $lt: now }) },
    { $set: { status: 'completed' } }
  );
  return res.modifiedCount;
}

async function runHourlyJobs() {
  if (running) return;
  running = true;
  try {
    const reminders = await sendEventReminders();
    const completed = await completeEndedOpportunities();
    if (reminders || completed) console.log(`[jobs] reminders sent: ${reminders}, opportunities completed: ${completed}`);
  } catch (err) {
    console.error('[jobs] failed:', err.message);
  } finally {
    running = false;
  }
}

function startJobs() {
  if (timer) return;
  runHourlyJobs();
  timer = setInterval(runHourlyJobs, HOUR);
  timer.unref();
}

function stopJobs() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { startJobs, stopJobs, runHourlyJobs, sendEventReminders, completeEndedOpportunities };
