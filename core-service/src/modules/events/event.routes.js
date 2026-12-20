const express = require('express');
const rateLimit = require('express-rate-limit');
const controller = require('./event.controller');
const { requireAuth, requireRole } = require('../../middlewares/auth');

const router = express.Router();
const writeLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, keyGenerator: (req) => req.user.id, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests' } });

router.post('/', requireAuth, writeLimiter, controller.record);
router.get('/me/affinity', requireAuth, controller.myAffinity);
router.get('/stats', requireAuth, requireRole('admin'), controller.stats);

module.exports = router;
