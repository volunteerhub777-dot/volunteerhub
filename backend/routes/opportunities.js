'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const { protect, optionalAuth, requireRole } = require('../middleware/auth');
const { validate, objectIdParam } = require('../middleware/validate');
const opp = require('../controllers/opportunitiesController');

router.param('id', objectIdParam);

const url = { protocols: ['http', 'https'], require_protocol: true };

/** Validation rules for create (all required fields) and update (everything optional). */
const rules = (optional) => {
  const f = (name) => (optional ? body(name).optional() : body(name));
  const toTime = (v) => (v instanceof Date ? v.getTime() : new Date(v).getTime());
  return [
    f('title').isString().trim().isLength({ min: 5, max: 120 }).withMessage('Title must be 5-120 characters'),
    f('description').isString().trim().isLength({ min: 20, max: 5000 }).withMessage('Description must be 20-5000 characters'),
    f('category').isMongoId().withMessage('A valid category is required'),
    f('startDate').isISO8601().withMessage('Start date must be a valid date').toDate(),
    f('endDate')
      .isISO8601().withMessage('End date must be a valid date').toDate()
      .custom((value, { req }) => {
        if (req.body.startDate && toTime(value) < toTime(req.body.startDate)) throw new Error('End date must be on or after the start date');
        return true;
      }),
    body('durationHours').optional({ values: 'falsy' }).isFloat({ min: 0.5, max: 24 }).withMessage('Duration must be between 0.5 and 24 hours').toFloat(),
    body('applicationDeadline')
      .optional({ values: 'falsy' })
      .isISO8601().withMessage('Application deadline must be a valid date').toDate()
      .custom((value, { req }) => {
        if (req.body.startDate && toTime(value) > toTime(req.body.startDate)) throw new Error('Application deadline must be on or before the start date');
        return true;
      }),
    body('requiredSkills').optional().isArray({ max: 15 }).withMessage('Provide at most 15 skills'),
    body('requiredSkills.*').isString().trim().isLength({ min: 1, max: 40 }).withMessage('Each skill must be 1-40 characters'),
    body('requirements').optional().isArray({ max: 10 }).withMessage('Provide at most 10 requirements'),
    body('requirements.*').isString().trim().isLength({ max: 120 }).withMessage('Each requirement must be at most 120 characters'),
    f('volunteersNeeded').isInt({ min: 1, max: 1000 }).withMessage('Volunteers needed must be a whole number from 1 to 1000').toInt(),
    body('location').optional().isObject().withMessage('Location must be an object'),
    body('location.type').optional().isIn(['onsite', 'remote']).withMessage('Location type must be onsite or remote'),
    body('location.address').optional({ values: 'null' }).isString().trim().isLength({ max: 200 }).withMessage('Address must be at most 200 characters'),
    body('location.city').optional({ values: 'null' }).isString().trim().isLength({ max: 80 }).withMessage('City must be at most 80 characters'),
    body('location.country').optional({ values: 'null' }).isString().trim().isLength({ max: 80 }).withMessage('Country must be at most 80 characters'),
    body('status').optional().isIn(optional ? ['draft', 'open', 'closed', 'completed', 'cancelled'] : ['draft', 'open']).withMessage('Invalid status'),
    body('imageUrl').optional({ values: 'falsy' }).isURL(url).withMessage('Image must be a valid http(s) URL').isLength({ max: 500 }),
    body('isFeatured').optional().isBoolean().withMessage('isFeatured must be true or false'),
    ...(optional
      ? []
      : [
          body('location').custom((loc) => {
            if (loc && loc.type === 'remote') return true;
            if (!loc || typeof loc.city !== 'string' || !loc.city.trim()) throw new Error('City is required for on-site opportunities');
            return true;
          }),
        ]),
    validate,
  ];
};

router.get('/', optionalAuth, opp.list);
router.get('/cities', opp.cities);
router.post('/', protect, requireRole('organization'), rules(false), opp.create);
router.get('/:id', optionalAuth, opp.getOne);
router.put('/:id', protect, requireRole('organization', 'admin'), rules(true), opp.update);
router.delete('/:id', protect, requireRole('organization', 'admin'), opp.remove);

router.get('/:id/applications', protect, requireRole('organization', 'admin'), opp.applications);
router.get('/:id/hours', protect, requireRole('organization', 'admin'), opp.hours);
router.post(
  '/:id/announcements',
  protect,
  requireRole('organization', 'admin'),
  [
    body('title').isString().trim().isLength({ min: 3, max: 150 }).withMessage('Title must be 3-150 characters'),
    body('message').isString().trim().isLength({ min: 5, max: 1000 }).withMessage('Message must be 5-1000 characters'),
    validate,
  ],
  opp.announce
);

module.exports = router;
