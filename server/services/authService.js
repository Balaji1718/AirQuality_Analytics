const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const { isMongoConnected } = require('../config/mongodb');

const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY = '7d';
const BCRYPT_SALT_ROUNDS = 12;

function getJwtAccessSecret() {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL CONFIGURATION ERROR: JWT_ACCESS_SECRET must be set in production environment.');
    }
    return 'dev_access_secret_fallback_key_change_in_production';
  }
  return secret;
}

function getJwtRefreshSecret() {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL CONFIGURATION ERROR: JWT_REFRESH_SECRET must be set in production environment.');
    }
    return 'dev_refresh_secret_fallback_key_change_in_production';
  }
  return secret;
}

/**
 * SHA-256 hash for raw refresh tokens before persisting.
 * Raw refresh tokens are never stored in the database.
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Guard function to verify MongoDB availability before executing operations.
 */
function ensureDbConnected() {
  if (!isMongoConnected()) {
    const error = new Error('Authentication service is temporarily unavailable (database offline)');
    error.statusCode = 503;
    throw error;
  }
}

/**
 * Register a new user.
 */
async function register({ email, password, name, role = 'user' }) {
  ensureDbConnected();

  if (!email || !password || !name) {
    const error = new Error('Email, password, and name are required');
    error.statusCode = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalizedEmail)) {
    const error = new Error('Please provide a valid email address');
    error.statusCode = 400;
    throw error;
  }

  if (password.length < 8) {
    const error = new Error('Password must be at least 8 characters long');
    error.statusCode = 400;
    throw error;
  }

  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    const error = new Error('A user with this email address already exists');
    error.statusCode = 409;
    throw error;
  }

  const allowedRoles = ['user', 'analyst', 'admin'];
  const userRole = allowedRoles.includes(role) ? role : 'user';

  // Explicit bcrypt hashing
  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

  const newUser = await User.create({
    email: normalizedEmail,
    passwordHash,
    name: name.trim(),
    role: userRole,
    isActive: true,
    tokenVersion: 0
  });

  return {
    id: newUser._id.toString(),
    email: newUser.email,
    name: newUser.name,
    role: newUser.role,
    createdAt: newUser.createdAt
  };
}

/**
 * Login user, verify credentials, issue access & refresh tokens.
 */
async function login({ email, password, deviceInfo = 'Unknown', ipAddress = null }) {
  ensureDbConnected();

  if (!email || !password) {
    const error = new Error('Email and password are required');
    error.statusCode = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();

  // Find user and explicitly select passwordHash
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  if (!user) {
    const error = new Error('Invalid email or password');
    error.statusCode = 401;
    throw error;
  }

  if (!user.isActive) {
    const error = new Error('Your account has been deactivated. Please contact an administrator.');
    error.statusCode = 403;
    throw error;
  }

  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordValid) {
    const error = new Error('Invalid email or password');
    error.statusCode = 401;
    throw error;
  }

  // Generate short-lived access token
  const accessToken = jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      tokenVersion: user.tokenVersion
    },
    getJwtAccessSecret(),
    { expiresIn: ACCESS_TOKEN_EXPIRY }
  );

  // Generate long-lived refresh token with unique jti payload
  const tokenId = crypto.randomBytes(16).toString('hex');
  const refreshToken = jwt.sign(
    {
      userId: user._id.toString(),
      jti: tokenId
    },
    getJwtRefreshSecret(),
    { expiresIn: REFRESH_TOKEN_EXPIRY }
  );

  // Store SHA-256 hash of refresh token
  const tokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  await RefreshToken.create({
    userId: user._id,
    tokenHash,
    deviceInfo,
    ipAddress,
    expiresAt
  });

  return {
    user: {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role
    },
    accessToken,
    refreshToken
  };
}

/**
 * Rotate refresh token: verify presented token, revoke it, and issue new pair.
 */
async function refresh({ refreshToken, deviceInfo = 'Unknown', ipAddress = null }) {
  ensureDbConnected();

  if (!refreshToken) {
    const error = new Error('Refresh token is required');
    error.statusCode = 400;
    throw error;
  }

  let decoded;
  try {
    decoded = jwt.verify(refreshToken, getJwtRefreshSecret());
  } catch (err) {
    const error = new Error('Invalid or expired refresh token');
    error.statusCode = 401;
    throw error;
  }

  const tokenHash = hashToken(refreshToken);
  
  // Atomically claim and revoke the refresh token to eliminate concurrency race conditions
  const storedToken = await RefreshToken.findOneAndUpdate(
    {
      tokenHash,
      revokedAt: null
    },
    {
      $set: {
        revokedAt: new Date()
      }
    },
    {
      returnDocument: 'before'
    }
  );

  if (!storedToken) {
    const error = new Error('Refresh token has been revoked or is invalid');
    error.statusCode = 401;
    throw error;
  }

  if (new Date() > storedToken.expiresAt) {
    const error = new Error('Refresh token has expired');
    error.statusCode = 401;
    throw error;
  }

  const user = await User.findById(decoded.userId);
  if (!user || !user.isActive) {
    const error = new Error('User not found or account is inactive');
    error.statusCode = 401;
    throw error;
  }

  // Generate new token pair
  const newAccessToken = jwt.sign(
    {
      userId: user._id.toString(),
      role: user.role,
      tokenVersion: user.tokenVersion
    },
    getJwtAccessSecret(),
    { expiresIn: ACCESS_TOKEN_EXPIRY }
  );

  const newTokenId = crypto.randomBytes(16).toString('hex');
  const newRefreshToken = jwt.sign(
    {
      userId: user._id.toString(),
      jti: newTokenId
    },
    getJwtRefreshSecret(),
    { expiresIn: REFRESH_TOKEN_EXPIRY }
  );

  const newTokenHash = hashToken(newRefreshToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    userId: user._id,
    tokenHash: newTokenHash,
    deviceInfo: deviceInfo || storedToken.deviceInfo,
    ipAddress: ipAddress || storedToken.ipAddress,
    expiresAt
  });

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken
  };
}

/**
 * Logout user by revoking the presented refresh token.
 */
async function logout({ refreshToken }) {
  ensureDbConnected();

  if (!refreshToken) {
    return { success: true, message: 'Logged out successfully' };
  }

  const tokenHash = hashToken(refreshToken);
  await RefreshToken.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  return { success: true, message: 'Logged out successfully' };
}

/**
 * Retrieve safe profile information for authenticated user.
 */
async function getCurrentUser(userId) {
  ensureDbConnected();

  const user = await User.findById(userId);
  if (!user || !user.isActive) {
    const error = new Error('User not found or account is inactive');
    error.statusCode = 404;
    throw error;
  }

  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

module.exports = {
  register,
  login,
  refresh,
  logout,
  getCurrentUser,
  getJwtAccessSecret,
  getJwtRefreshSecret,
  hashToken
};
