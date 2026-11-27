'use strict';

const router = require('express').Router();
const { authenticate, requireProfile } = require('../middleware/auth');
const auth = require('../controllers/authController');

router.post('/sync', authenticate, auth.sync);
router.get('/me', authenticate, requireProfile, auth.me);

module.exports = router;
