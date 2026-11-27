'use strict';

const router = require('express').Router();
const { protect } = require('../middleware/auth');
const { objectIdParam } = require('../middleware/validate');
const notifications = require('../controllers/notificationsController');

router.param('id', objectIdParam);
router.use(protect);

router.get('/', notifications.list);
router.get('/unread-count', notifications.unreadCount);
router.patch('/read-all', notifications.readAll);
router.patch('/:id/read', notifications.markRead);
router.delete('/:id', notifications.remove);

module.exports = router;
