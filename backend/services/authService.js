'use strict';

const { User, Organization } = require('../models');
const ApiError = require('../utils/ApiError');
const { notify } = require('./notificationService');
const activity = require('./activityService');

const clip = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);

function pickFullName(meta, email) {
  let name = clip(meta.full_name, 80) || clip(meta.name, 80) || clip(email.split('@')[0], 80) || 'New Member';
  if (name.length < 2) name = `${name} User`;
  return name;
}

/** Builds the Organization for an organization-type account from Supabase metadata. */
async function createOrganizationFor(user, meta) {
  let name = clip(meta.organization_name, 120) || clip(meta.full_name, 120) || user.fullName;
  if (!name || name.length < 2) name = `${user.fullName} Organization`;
  const city = clip(meta.organization_city, 80);
  const country = clip(meta.organization_country, 80);
  const description = clip(meta.organization_description, 2000);
  try {
    const org = await Organization.create({
      owner: user._id,
      name,
      description,
      contact: { email: user.email },
      location: { city, country },
    });
    user.organization = org._id;
    await user.save();
    return org;
  } catch (err) {
    if (err && err.code === 11000) return Organization.findOne({ owner: user._id }); // concurrent sync
    throw err;
  }
}

/**
 * Idempotent profile sync (POST /api/auth/sync).
 * The role is read ONLY from Supabase `user_metadata.account_type` (server-side, trusted)
 * and only 'volunteer' | 'organization' are accepted - anything else becomes 'volunteer'.
 * `admin` can never be obtained through this path.
 */
async function syncUser(authUser) {
  const email = String(authUser.email || '').toLowerCase().trim();
  if (!email) throw ApiError.badRequest('The authenticated account has no email address.');
  const meta = authUser.user_metadata || {};

  let user = await User.findOne({ supabaseId: authUser.id });
  let created = false;

  if (!user) {
    const sameEmail = await User.findOne({ email });
    if (sameEmail) {
      if (sameEmail.supabaseId.startsWith('seed-')) {
        // Seeded demo profile: adopt it instead of creating a duplicate.
        sameEmail.supabaseId = authUser.id;
        user = await sameEmail.save();
      } else {
        throw ApiError.conflict('A profile with this email is already linked to another account.');
      }
    } else {
      const role = meta.account_type === 'organization' ? 'organization' : 'volunteer';
      try {
        user = await User.create({ supabaseId: authUser.id, email, fullName: pickFullName(meta, email), role });
        created = true;
      } catch (err) {
        if (err && err.code === 11000) {
          user = await User.findOne({ supabaseId: authUser.id }); // lost a concurrent-sync race
          if (!user) throw err;
        } else {
          throw err;
        }
      }
    }
  }

  if (user.status === 'suspended') throw ApiError.forbidden('Your account has been suspended.', 'ACCOUNT_SUSPENDED');

  let organization = null;
  if (user.role === 'organization') {
    organization = user.organization ? await Organization.findById(user.organization) : null;
    if (!organization) organization = await Organization.findOne({ owner: user._id });
    if (!organization) organization = await createOrganizationFor(user, meta);
    else if (!user.organization) {
      user.organization = organization._id;
      await user.save();
    }
  }

  user.lastLoginAt = new Date();
  await user.save();

  if (created) {
    await activity.log(user, 'user.registered', 'User', user._id, `${user.fullName} registered as ${user.role}`);
    await notify(user._id, {
      title: 'Welcome to VolunteerHub!',
      message:
        user.role === 'organization'
          ? 'Your organization account is ready. Complete your profile and publish your first opportunity.'
          : 'Your account is ready. Browse opportunities and start making a difference.',
      type: 'system',
      link: user.role === 'organization' ? '/organization-dashboard.html' : '/opportunities.html',
    });
  }
  return { user, organization, created };
}

module.exports = { syncUser };
