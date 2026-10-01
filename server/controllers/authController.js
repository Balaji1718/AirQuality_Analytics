const authService = require('../services/authService');

/**
 * Thin controller for authentication endpoints.
 */

// POST /api/auth/register
async function register(req, res, next) {
  try {
    const { email, password, name, role } = req.body || {};
    const result = await authService.register({ email, password, name, role });
    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: result
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      success: false,
      error: err.message || 'Registration failed'
    });
  }
}

// POST /api/auth/login
async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    const deviceInfo = req.headers['user-agent'] || 'Unknown';
    const ipAddress = req.ip || req.connection?.remoteAddress || null;

    const result = await authService.login({ email, password, deviceInfo, ipAddress });
    return res.status(200).json({
      success: true,
      message: 'Login successful',
      ...result
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      success: false,
      error: err.message || 'Login failed'
    });
  }
}

// POST /api/auth/refresh
async function refresh(req, res, next) {
  try {
    const { refreshToken } = req.body || {};
    const deviceInfo = req.headers['user-agent'] || 'Unknown';
    const ipAddress = req.ip || req.connection?.remoteAddress || null;

    const result = await authService.refresh({ refreshToken, deviceInfo, ipAddress });
    return res.status(200).json({
      success: true,
      message: 'Token refreshed successfully',
      ...result
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      success: false,
      error: err.message || 'Token refresh failed'
    });
  }
}

// POST /api/auth/logout
async function logout(req, res, next) {
  try {
    const { refreshToken } = req.body || {};
    const result = await authService.logout({ refreshToken });
    return res.status(200).json(result);
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      success: false,
      error: err.message || 'Logout failed'
    });
  }
}

// GET /api/auth/me
async function getMe(req, res, next) {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    const user = await authService.getCurrentUser(userId);
    return res.status(200).json({
      success: true,
      user
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({
      success: false,
      error: err.message || 'Failed to retrieve profile'
    });
  }
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  getMe
};
