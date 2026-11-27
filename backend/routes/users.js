'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const { protect, requireRole } = require('../middleware/auth');
const { validate, objectIdParam } = require('../middleware/validate');
const users = require('../controllers/usersController');

router.param('id', objectIdParam);

const url = { protocols: ['http', 'https'], require_protocol: true };

const profileRules = [
  body('fullName').optional().isString().trim().isLength({ min: 2, max: 80 }).withMessage('Full name must be 2-80 characters'),
  body('phone').optional({ values: 'null' }).isString().trim().isLength({ max: 30 }).withMessage('Phone must be at most 30 characters'),
  body('bio').optional({ values: 'null' }).isString().trim().isLength({ max: 600 }).withMessage('Bio must be at most 600 characters'),
  body('location').optional({ values: 'null' }).isObject().withMessage('Location must be an object'),
  body('location.city').optional({ values: 'null' }).isString().trim().isLength({ max: 80 }).withMessage('City must be at most 80 characters'),
  body('location.country').optional({ values: 'null' }).isString().trim().isLength({ max: 80 }).withMessage('Country must be at most 80 characters'),
  body('skills').optional().isArray({ max: 20 }).withMessage('Provide at most 20 skills'),
  body('skills.*').isString().trim().isLength({ min: 1, max: 40 }).withMessage('Each skill must be 1-40 characters'),
  body('interests').optional().isArray({ max: 20 }).withMessage('Provide at most 20 interests'),
  body('interests.*').isString().trim().isLength({ min: 1, max: 60 }).withMessage('Each interest must be 1-60 characters'),
  body('availability').optional({ values: 'falsy' }).isIn(['weekdays', 'weekends', 'evenings', 'flexible']).withMessage('Invalid availability'),
  body('avatarUrl').optional({ values: 'falsy' }).isURL(url).withMessage('Avatar must be a valid http(s) URL').isLength({ max: 500 }),
  validate,
];

router.put('/me', protect, profileRules, users.updateMe);
router.delete('/me', protect, users.deleteMe);
router.get('/me/dashboard', protect, requireRole('volunteer'), users.dashboard);
router.get('/me/history', protect, requireRole('volunteer'), users.history);
router.get('/:id', protect, users.getById);

module.exports = router;
