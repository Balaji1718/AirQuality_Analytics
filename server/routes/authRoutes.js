const express = require('express');
const authController = require('../controllers/authController');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

/**
 * Authentication & Session Management Routes
 * Mounted at /api/auth
 */

// Public Endpoints
router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);

// Protected Endpoints
router.get('/me', verifyToken, authController.getMe);

module.exports = router;
