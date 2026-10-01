const jwt = require('jsonwebtoken');
const { getJwtAccessSecret } = require('../services/authService');
const { isMongoConnected } = require('../config/mongodb');
const User = require('../models/User');

/**
 * Middleware to verify JWT Access Token from Authorization: Bearer <token>
 */
async function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization || req.headers.Authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      error: 'Access denied. No bearer token provided.'
    });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, getJwtAccessSecret());

    // If MongoDB is connected, verify user still exists, is active, and tokenVersion matches
    if (isMongoConnected()) {
      const user = await User.findById(decoded.userId).select('role isActive tokenVersion');
      if (!user || !user.isActive) {
        return res.status(401).json({
          success: false,
          error: 'User account is inactive or no longer exists.'
        });
      }

      if (decoded.tokenVersion !== undefined && user.tokenVersion !== decoded.tokenVersion) {
        return res.status(401).json({
          success: false,
          error: 'Token has been invalidated. Please log in again.'
        });
      }
    }

    // Attach safe user context
    req.user = {
      userId: decoded.userId,
      role: decoded.role,
      tokenVersion: decoded.tokenVersion
    };

    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: 'Access token has expired. Please refresh your token.',
        isExpired: true
      });
    }

    return res.status(401).json({
      success: false,
      error: 'Invalid access token.'
    });
  }
}

/**
 * Middleware for Role-Based Access Control (RBAC).
 * Expects verifyToken to have already run.
 */
function requireRole(allowedRoles = []) {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];

  return function (req, res, next) {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required'
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: `Access forbidden: requires one of the following roles: [${roles.join(', ')}]`
      });
    }

    return next();
  };
}

module.exports = {
  verifyToken,
  requireRole
};
