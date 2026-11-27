'use strict';

const router = require('express').Router();
const stats = require('../controllers/statsController');

router.get('/public', stats.publicStats);

module.exports = router;
