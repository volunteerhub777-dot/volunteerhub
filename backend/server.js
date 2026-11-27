'use strict';

const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
require('./config/supabase'); // logs a clear warning when auth is not configured
const app = require('./app');
const { startJobs, stopJobs } = require('./services/jobs');

let server;

async function main() {
  await connectDB();
  server = app.listen(env.port, () => {
    console.log(`[server] VolunteerHub listening on http://localhost:${env.port} (APP_URL ${env.appUrl}, ${env.nodeEnv})`);
  });
  server.on('error', (err) => {
    console.error('[server] failed to start:', err.message);
    process.exit(1);
  });
  startJobs();
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[server] ${signal} received, shutting down...`);
  stopJobs();
  const force = setTimeout(() => process.exit(1), 8000);
  force.unref();
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
  } catch (err) {
    console.error('[server] error during shutdown:', err.message);
  }
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => console.error('[server] unhandled rejection:', reason));

main().catch((err) => {
  console.error('[server] startup failed:', err.message);
  process.exit(1);
});
