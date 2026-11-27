'use strict';

const express = require('express');
const config = require('../controllers/configController');

const router = express.Router();

router.get('/config', config.getConfig);
router.get('/health', config.health);

router.use('/stats', require('./stats'));
router.use('/categories', require('./categories'));
router.use('/opportunities', require('./opportunities'));
router.use('/organizations', require('./organizations'));
router.use('/auth', require('./auth'));
router.use('/users', require('./users'));
router.use('/applications', require('./applications'));
router.use('/hours', require('./hours'));
router.use('/notifications', require('./notifications'));
router.use('/contact', require('./contact'));
router.use('/admin', require('./admin'));

module.exports = router;
