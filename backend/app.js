'use strict';

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const env = require('./config/env');
const sanitize = require('./middleware/sanitize');
const { errorHandler, apiNotFound } = require('./middleware/errorHandler');
const apiRoutes = require('./routes');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.trustProxy);
app.set('query parser', 'simple'); // flat string values only: no nested ?a[$ne]=x objects

// --- Security headers + Content Security Policy (SPEC section 8) -------------------------
const connectSrc = ["'self'"];
if (env.supabaseUrl) {
  try {
    const { host } = new URL(env.supabaseUrl);
    connectSrc.push(`https://${host}`, `wss://${host}`);
  } catch {
    /* invalid SUPABASE_URL: leave connect-src at 'self' */
  }
}

app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        scriptSrcAttr: ["'none'"], // no inline event handlers
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        // No inline style="" attributes anywhere in the frontend: dynamic colours/widths are applied through the
        // CSSOM (el.style.setProperty from data-cat-color / data-pct, see frontend/js/core/ui.js), which CSP allows.
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc,
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        // Only upgrade when the app itself is served over https (would break http://localhost).
        ...(env.appUrl.startsWith('https://') ? { upgradeInsecureRequests: [] } : {}),
      },
    },
  })
);

// Same-origin app: cross-origin requests are only accepted from APP_URL.
app.use(
  cors({
    origin: (origin, cb) => cb(null, !origin || origin === env.appUrl),
  })
);

// --- Rate limiting ------------------------------------------------------------------------
const limiterResponse = (message) => ({ success: false, error: { code: 'RATE_LIMITED', message } });
app.use(
  '/api',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.rateLimitApi,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: limiterResponse('Too many requests. Please try again later.'),
  })
);
app.use(
  '/api/auth',
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.rateLimitAuth,
    // Only profile-changing calls (POST /api/auth/sync) are strictly limited. GET /api/auth/me
    // is called on every dashboard page load and is covered by the general /api limiter.
    skip: (req) => req.method === 'GET',
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: limiterResponse('Too many authentication requests. Please try again later.'),
  })
);

// --- Parsers / sanitising / logging --------------------------------------------------------
app.use(express.json({ limit: '100kb' }));
app.use(sanitize);
if (!env.isProd && process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// --- API --------------------------------------------------------------------------------------
app.use('/api', apiRoutes);
app.use('/api', apiNotFound); // unknown /api/... -> JSON 404

// --- Static frontend ------------------------------------------------------------------------
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir, { extensions: ['html'] }));
app.use((req, res) => {
  res.status(404).type('text/plain').send('404 - Page not found');
});

app.use(errorHandler);

module.exports = app;
