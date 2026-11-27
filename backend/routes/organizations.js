'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const { protect, requireRole } = require('../middleware/auth');
const { validate, objectIdParam } = require('../middleware/validate');
const orgs = require('../controllers/organizationsController');

router.param('id', objectIdParam);

const url = { protocols: ['http', 'https'], require_protocol: true };
const text = (name, max, label) =>
  body(name).optional({ values: 'null' }).isString().trim().isLength({ max }).withMessage(`${label} must be at most ${max} characters`);

const updateRules = [
  body('name').optional().isString().trim().isLength({ min: 2, max: 120 }).withMessage('Name must be 2-120 characters'),
  text('description', 2000, 'Description'),
  text('mission', 300, 'Mission'),
  body('logoUrl').optional({ values: 'falsy' }).isURL(url).withMessage('Logo must be a valid http(s) URL').isLength({ max: 500 }),
  body('website').optional({ values: 'falsy' }).isURL(url).withMessage('Website must be a valid http(s) URL').isLength({ max: 300 }),
  body('contact').optional({ values: 'null' }).isObject().withMessage('Contact must be an object'),
  body('contact.email').optional({ values: 'falsy' }).isEmail().withMessage('Contact email is invalid').isLength({ max: 254 }),
  text('contact.phone', 30, 'Contact phone'),
  body('contact.website').optional({ values: 'falsy' }).isURL(url).withMessage('Contact website must be a valid http(s) URL').isLength({ max: 300 }),
  body('location').optional({ values: 'null' }).isObject().withMessage('Location must be an object'),
  text('location.address', 200, 'Address'),
  text('location.city', 80, 'City'),
  text('location.country', 80, 'Country'),
  body('focusAreas').optional().isArray({ max: 10 }).withMessage('Choose at most 10 focus areas'),
  body('focusAreas.*').isMongoId().withMessage('Invalid focus area'),
  validate,
];

// "me" routes first so they are not captured by /:id
router.get('/me', protect, requireRole('organization'), orgs.getMine);
router.put('/me', protect, requireRole('organization'), updateRules, orgs.updateMine);
router.get('/me/dashboard', protect, requireRole('organization'), orgs.dashboard);
router.get('/me/opportunities', protect, requireRole('organization'), orgs.myOpportunities);
router.get('/me/volunteers', protect, requireRole('organization'), orgs.myVolunteers);

router.get('/:id', orgs.getPublic);

module.exports = router;
