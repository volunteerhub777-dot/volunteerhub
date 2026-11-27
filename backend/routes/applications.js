'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const { protect, requireRole } = require('../middleware/auth');
const { validate, objectIdParam } = require('../middleware/validate');
const applications = require('../controllers/applicationsController');

router.param('id', objectIdParam);

router.post(
  '/',
  protect,
  requireRole('volunteer'),
  [
    body('opportunityId').isMongoId().withMessage('A valid opportunityId is required'),
    body('message').optional({ values: 'null' }).isString().trim().isLength({ max: 1000 }).withMessage('Message must be at most 1000 characters'),
    validate,
  ],
  applications.create
);
router.get('/me', protect, requireRole('volunteer'), applications.mine);
router.patch('/:id/cancel', protect, requireRole('volunteer'), applications.cancel);
router.patch(
  '/:id/status',
  protect,
  requireRole('organization', 'admin'),
  [
    body('status').isIn(['accepted', 'rejected']).withMessage('Status must be accepted or rejected'),
    body('note').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('Note must be at most 500 characters'),
    validate,
  ],
  applications.setStatus
);

module.exports = router;
