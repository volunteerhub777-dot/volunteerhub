'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const { optionalAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const contact = require('../controllers/contactController');

// Stricter than the global API limit: ~5 messages per 15 minutes per IP. Rejected (invalid) requests do not count.
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.rateLimitContact,
  skipFailedRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'You have sent several messages recently. Please try again in a few minutes.' } },
});

router.post(
  '/',
  contactLimiter,
  optionalAuth,
  [
    body('name').isString().trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2-80 characters'),
    body('email').isString().trim().isEmail().withMessage('Enter a valid email address').isLength({ max: 254 }).normalizeEmail({ gmail_remove_dots: false, gmail_remove_subaddress: false }),
    body('subject').isString().trim().isLength({ min: 3, max: 120 }).withMessage('Subject must be 3-120 characters'),
    body('message').isString().trim().isLength({ min: 10, max: 2000 }).withMessage('Message must be 10-2000 characters'),
    validate,
  ],
  contact.create
);

module.exports = router;
