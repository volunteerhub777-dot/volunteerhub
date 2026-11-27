'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const { protect, requireRole } = require('../middleware/auth');
const { validate, objectIdParam } = require('../middleware/validate');
const hours = require('../controllers/hoursController');

router.param('id', objectIdParam);

const rules = (isCreate) => {
  const f = (name) => (isCreate ? body(name) : body(name).optional());
  return [
    ...(isCreate ? [body('applicationId').isMongoId().withMessage('A valid applicationId is required')] : []),
    f('date').isISO8601().withMessage('Date must be a valid date'),
    body('hours').optional().isFloat({ min: 0, max: 24 }).withMessage('Hours must be between 0 and 24').toFloat(),
    body('attendanceStatus').optional().isIn(['present', 'absent', 'late', 'excused']).withMessage('Invalid attendance status'),
    body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('Notes must be at most 500 characters'),
    validate,
  ];
};

router.get('/me', protect, requireRole('volunteer'), hours.mine);
router.post('/', protect, requireRole('organization', 'admin'), rules(true), hours.create);
router.put('/:id', protect, requireRole('organization', 'admin'), rules(false), hours.update);
router.delete('/:id', protect, requireRole('organization', 'admin'), hours.remove);

module.exports = router;
