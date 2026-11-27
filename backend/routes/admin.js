'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const { protect, requireRole } = require('../middleware/auth');
const { validate, objectIdParam } = require('../middleware/validate');
const admin = require('../controllers/adminController');
const categories = require('../controllers/categoriesController');

router.param('id', objectIdParam);
router.use(protect, requireRole('admin'));

router.get('/stats', admin.stats);

router.get('/users', admin.listUsers);
router.patch(
  '/users/:id',
  [
    body('role').optional().isIn(['volunteer', 'organization', 'admin']).withMessage('Invalid role'),
    body('status').optional().isIn(['active', 'suspended']).withMessage('Invalid status'),
    body().custom((b) => {
      if (b.role === undefined && b.status === undefined) throw new Error('Provide role and/or status');
      return true;
    }),
    validate,
  ],
  admin.updateUser
);
router.delete('/users/:id', admin.deleteUser);

router.get('/organizations', admin.listOrganizations);
router.patch(
  '/organizations/:id',
  [body('verificationStatus').isIn(['pending', 'verified', 'rejected']).withMessage('Invalid verification status'), validate],
  admin.updateOrganization
);

router.get('/opportunities', admin.listOpportunities);
router.patch(
  '/opportunities/:id',
  [
    body('status').optional().isIn(['draft', 'open', 'closed', 'completed', 'cancelled']).withMessage('Invalid status'),
    body('isFeatured').optional().isBoolean().withMessage('isFeatured must be true or false'),
    body().custom((b) => {
      if (b.status === undefined && b.isFeatured === undefined) throw new Error('Provide status and/or isFeatured');
      return true;
    }),
    validate,
  ],
  admin.updateOpportunity
);

router.get('/categories', categories.adminList);
router.get('/applications', admin.listApplications);
router.get('/activity', admin.activity);

router.get('/messages', admin.listMessages);
router.patch(
  '/messages/:id',
  [body('status').isIn(['new', 'read', 'archived']).withMessage('Invalid status'), validate],
  admin.updateMessage
);
router.delete('/messages/:id', admin.deleteMessage);

module.exports = router;
