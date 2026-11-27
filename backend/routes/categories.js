'use strict';

const router = require('express').Router();
const { body } = require('express-validator');
const { protect, requireRole } = require('../middleware/auth');
const { validate, objectIdParam } = require('../middleware/validate');
const categories = require('../controllers/categoriesController');

router.param('id', objectIdParam);

const rules = (optional) => {
  const f = (name) => (optional ? body(name).optional() : body(name));
  return [
    f('name').isString().trim().isLength({ min: 2, max: 60 }).withMessage('Name must be 2-60 characters'),
    body('description').optional({ values: 'null' }).isString().trim().isLength({ max: 300 }).withMessage('Description must be at most 300 characters'),
    body('icon').optional({ values: 'null' }).isString().trim().isLength({ max: 16 }).withMessage('Icon must be a single emoji'),
    body('color').optional({ values: 'falsy' }).matches(/^#[0-9a-fA-F]{6}$/).withMessage('Color must be a hex value like #15803d'),
    body('isActive').optional().isBoolean().withMessage('isActive must be true or false').toBoolean(),
    validate,
  ];
};

router.get('/', categories.list);
router.post('/', protect, requireRole('admin'), rules(false), categories.create);
router.put('/:id', protect, requireRole('admin'), rules(true), categories.update);
router.delete('/:id', protect, requireRole('admin'), categories.remove);

module.exports = router;
