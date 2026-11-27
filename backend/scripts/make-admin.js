'use strict';

/**
 * Usage:  npm run make-admin -- someone@example.com
 * Grants the `admin` role to an EXISTING MongoDB user (the person must have
 * logged in at least once so that POST /api/auth/sync created their profile).
 */
const { connectDB, disconnectDB } = require('../config/db');
const { User, ActivityLog } = require('../models');

async function main() {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    console.error('Usage: npm run make-admin -- someone@example.com');
    process.exitCode = 1;
    return;
  }
  await connectDB();
  const user = await User.findOne({ email });
  if (!user) {
    console.error(`No user with email "${email}" exists in MongoDB yet.`);
    console.error('Ask them to register, verify their email and log in once (this creates the profile), then run this command again.');
    process.exitCode = 1;
    return;
  }
  if (user.role === 'admin') {
    console.log(`${email} is already an admin.`);
    return;
  }
  const previous = user.role;
  user.role = 'admin';
  await user.save();
  await ActivityLog.create({
    actor: user._id,
    action: 'user.role_changed',
    targetType: 'User',
    targetId: user._id,
    summary: `${email} was promoted from ${previous} to admin via CLI`,
  });
  console.log(`Done: ${email} is now an admin (was ${previous}). They may need to reload the app.`);
}

main()
  .catch((err) => {
    console.error('make-admin failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => disconnectDB().catch(() => {}));
