const assert = require('assert');
const mongoose = require('mongoose');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

require('dotenv').config();

const { connectMongoDB, disconnectMongoDB } = require('../config/mongodb');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const authService = require('../services/authService');
const { verifyToken, requireRole } = require('../middleware/auth');

async function runTests() {
  console.log('🚀 Starting Phase 2 Auth Integration & Regression Test Suite on MongoDB Atlas...\n');

  try {
    // 1. Connect to MongoDB
    console.log('1. Connecting to MongoDB Atlas cluster...');
    const connected = await connectMongoDB();
    assert.strictEqual(connected, true, 'MongoDB should connect successfully');
    console.log('   ✅ MongoDB connected.\n');

    // Clean up test users and their tokens before testing
    const existingTestUsers = await User.find({ email: /@testauth\.com$/ }).select('_id');
    const existingIds = existingTestUsers.map(u => u._id);
    if (existingIds.length > 0) {
      await RefreshToken.deleteMany({ userId: { $in: existingIds } });
      await User.deleteMany({ _id: { $in: existingIds } });
    }

    // 2. Test Registration
    console.log('2. Testing Registration...');
    const regResult = await authService.register({
      email: 'John.Doe@TestAuth.com', // test case-insensitivity
      password: 'StrongPassword123!',
      name: 'John Doe'
    });

    assert.ok(regResult.id, 'Registration must return user id');
    assert.strictEqual(regResult.email, 'john.doe@testauth.com', 'Email must be lowercased');
    assert.strictEqual(regResult.name, 'John Doe', 'Name must match');
    assert.strictEqual(regResult.role, 'user', 'Default role must be user');
    assert.strictEqual(regResult.passwordHash, undefined, 'passwordHash MUST NOT be in response');

    // Verify DB record directly
    const dbUser = await User.findById(regResult.id).select('+passwordHash');
    assert.ok(dbUser.passwordHash, 'DB record must store passwordHash');
    assert.notStrictEqual(dbUser.passwordHash, 'StrongPassword123!', 'passwordHash must be hashed with bcrypt');
    assert.ok(dbUser.passwordHash.startsWith('$2'), 'Must be a bcrypt hash');
    console.log('   ✅ Registration created user with hashed password and without leaking hash.\n');

    // 3. Test Duplicate Registration rejection
    console.log('3. Testing Duplicate Registration Rejection...');
    let dupFailed = false;
    try {
      await authService.register({
        email: 'john.doe@testauth.com',
        password: 'AnotherPassword123!',
        name: 'John Clone'
      });
    } catch (err) {
      dupFailed = true;
      assert.strictEqual(err.statusCode, 409, 'Duplicate email must return 409');
      console.log('   ✅ Duplicate registration rejected with 409 Conflict.');
    }
    assert.ok(dupFailed, 'Duplicate registration should throw');

    // 4. Test Invalid Email & Short Password
    console.log('\n4. Testing Input Validation...');
    let badEmail = false;
    try {
      await authService.register({ email: 'not-an-email', password: 'ValidPassword123', name: 'Test' });
    } catch (err) {
      badEmail = true;
      assert.strictEqual(err.statusCode, 400);
    }
    assert.ok(badEmail, 'Bad email rejected with 400');

    let shortPass = false;
    try {
      await authService.register({ email: 'valid@testauth.com', password: 'short', name: 'Test' });
    } catch (err) {
      shortPass = true;
      assert.strictEqual(err.statusCode, 400);
    }
    assert.ok(shortPass, 'Short password rejected with 400');
    console.log('   ✅ Email format and min password length (8 chars) enforced.\n');

    // 5. Test Login (Invalid credentials)
    console.log('5. Testing Login Failure Cases...');
    let badPass = false;
    try {
      await authService.login({ email: 'john.doe@testauth.com', password: 'WrongPassword!' });
    } catch (err) {
      badPass = true;
      assert.strictEqual(err.statusCode, 401);
    }
    assert.ok(badPass, 'Incorrect password rejected with 401');

    let nonExistent = false;
    try {
      await authService.login({ email: 'unknown@testauth.com', password: 'Password123!' });
    } catch (err) {
      nonExistent = true;
      assert.strictEqual(err.statusCode, 401);
    }
    assert.ok(nonExistent, 'Unknown user rejected with 401');
    console.log('   ✅ Invalid credentials correctly rejected.\n');

    // 6. Test Successful Login
    console.log('6. Testing Successful Login...');
    const loginResult = await authService.login({
      email: 'john.doe@testauth.com',
      password: 'StrongPassword123!',
      deviceInfo: 'NodeTestRunner',
      ipAddress: '127.0.0.1'
    });

    assert.ok(loginResult.accessToken, 'Must return accessToken');
    assert.ok(loginResult.refreshToken, 'Must return refreshToken');
    assert.strictEqual(loginResult.user.passwordHash, undefined, 'passwordHash MUST NOT be returned');
    assert.strictEqual(loginResult.user.email, 'john.doe@testauth.com');

    // Verify Access Token payload
    const decodedAccess = jwt.verify(loginResult.accessToken, process.env.JWT_ACCESS_SECRET);
    assert.strictEqual(decodedAccess.userId, dbUser._id.toString());
    assert.strictEqual(decodedAccess.role, 'user');
    assert.strictEqual(decodedAccess.tokenVersion, 0);

    // Verify Refresh Token in DB is ONLY hashed
    const expectedHash = crypto.createHash('sha256').update(loginResult.refreshToken).digest('hex');
    const storedToken = await RefreshToken.findOne({ tokenHash: expectedHash });
    assert.ok(storedToken, 'RefreshToken must be found by SHA-256 hash');
    assert.strictEqual(storedToken.userId.toString(), dbUser._id.toString());
    assert.strictEqual(storedToken.revokedAt, null, 'Must not be revoked');
    assert.strictEqual(storedToken.deviceInfo, 'NodeTestRunner');
    assert.strictEqual(storedToken.ipAddress, '127.0.0.1');

    // Verify RAW refresh token was NOT stored
    const rawStored = await RefreshToken.findOne({ tokenHash: loginResult.refreshToken });
    assert.strictEqual(rawStored, null, 'Raw refresh token must NEVER be stored in DB');
    console.log('   ✅ Login succeeded. Access token payload verified. Refresh token stored ONLY as SHA-256 hash.\n');

    // 7. Test Refresh Token Rotation
    console.log('7. Testing Refresh Token Rotation...');
    const refreshResult = await authService.refresh({
      refreshToken: loginResult.refreshToken,
      ipAddress: '127.0.0.1',
      deviceInfo: 'NodeTestRunner-Rotated'
    });

    assert.ok(refreshResult.accessToken, 'Must return new accessToken');
    assert.ok(refreshResult.refreshToken, 'Must return new refreshToken');
    assert.notStrictEqual(refreshResult.refreshToken, loginResult.refreshToken, 'Rotated token must differ from old token');

    // Verify old refresh token is marked revoked
    const oldTokenDoc = await RefreshToken.findOne({ tokenHash: expectedHash });
    assert.ok(oldTokenDoc.revokedAt !== null, 'Old refresh token must be revoked');

    // Verify new refresh token is active
    const newHash = crypto.createHash('sha256').update(refreshResult.refreshToken).digest('hex');
    const newTokenDoc = await RefreshToken.findOne({ tokenHash: newHash });
    assert.ok(newTokenDoc, 'New refresh token must exist in DB');
    assert.strictEqual(newTokenDoc.revokedAt, null, 'New token must not be revoked');

    // Verify reusing old revoked token fails
    let reuseOldFailed = false;
    try {
      await authService.refresh({ refreshToken: loginResult.refreshToken });
    } catch (err) {
      reuseOldFailed = true;
      assert.strictEqual(err.statusCode, 401, 'Reused old token must be rejected with 401');
    }
    assert.ok(reuseOldFailed, 'Reused revoked token was correctly rejected');
    console.log('   ✅ Token rotation verified: old token revoked, new token issued, reuse rejected.\n');

    // 8. Test Logout
    console.log('8. Testing Logout...');
    const logoutResult = await authService.logout({ refreshToken: refreshResult.refreshToken });
    assert.strictEqual(logoutResult.success, true);

    // Verify token is now revoked
    const loggedOutDoc = await RefreshToken.findOne({ tokenHash: newHash });
    assert.ok(loggedOutDoc.revokedAt !== null, 'Token must be marked revoked after logout');

    // Refresh after logout fails
    let refreshAfterLogoutFailed = false;
    try {
      await authService.refresh({ refreshToken: refreshResult.refreshToken });
    } catch (err) {
      refreshAfterLogoutFailed = true;
      assert.strictEqual(err.statusCode, 401);
    }
    assert.ok(refreshAfterLogoutFailed, 'Refresh with logged out token rejected');
    console.log('   ✅ Logout verified: refresh token revoked and cannot be refreshed.\n');

    // 9. Test Auth Middleware: verifyToken & requireRole
    console.log('9. Testing verifyToken and requireRole Middlewares...');
    // Create new login for middleware tests
    const freshLogin = await authService.login({
      email: 'john.doe@testauth.com',
      password: 'StrongPassword123!'
    });

    // 9a. Missing Authorization header
    let req = { headers: {} };
    let res = { status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } };
    let nextCalled = false;
    await verifyToken(req, res, () => { nextCalled = true; });
    assert.strictEqual(nextCalled, false);
    assert.strictEqual(res.statusCode, 401);

    // 9b. Malformed Authorization header
    req = { headers: { authorization: 'Basic 12345' } };
    res = { status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } };
    nextCalled = false;
    await verifyToken(req, res, () => { nextCalled = true; });
    assert.strictEqual(nextCalled, false);
    assert.strictEqual(res.statusCode, 401);

    // 9c. Valid Bearer Token
    req = { headers: { authorization: `Bearer ${freshLogin.accessToken}` } };
    res = { status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } };
    nextCalled = false;
    await verifyToken(req, res, () => { nextCalled = true; });
    assert.strictEqual(nextCalled, true, 'verifyToken should call next() for valid token');
    assert.strictEqual(req.user.userId, dbUser._id.toString());
    assert.strictEqual(req.user.role, 'user');
    assert.strictEqual(req.user.passwordHash, undefined, 'req.user must not have passwordHash');

    // 9d. requireRole checks
    // req.user has role 'user'
    let adminRoleMiddleware = requireRole('admin');
    let roleNextCalled = false;
    res = { status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } };
    adminRoleMiddleware(req, res, () => { roleNextCalled = true; });
    assert.strictEqual(roleNextCalled, false, 'User role should be blocked from admin role');
    assert.strictEqual(res.statusCode, 403, 'requireRole should return 403 Forbidden');

    let userRoleMiddleware = requireRole('user', 'admin');
    roleNextCalled = false;
    userRoleMiddleware(req, res, () => { roleNextCalled = true; });
    assert.strictEqual(roleNextCalled, true, 'Matching role should pass requireRole');
    console.log('   ✅ Middleware verified: bearer parsing, token validation, req.user attachment, and RBAC 403 enforcement.\n');

    // 10. Inactive User Check
    console.log('10. Testing Inactive User Handling...');
    await User.findByIdAndUpdate(dbUser._id, { isActive: false });
    let inactiveLoginFailed = false;
    try {
      await authService.login({
        email: 'john.doe@testauth.com',
        password: 'StrongPassword123!'
      });
    } catch (err) {
      inactiveLoginFailed = true;
      assert.strictEqual(err.statusCode, 403, 'Inactive user login should throw 403 Forbidden');
      assert.ok(err.message.includes('deactivated'));
    }
    assert.ok(inactiveLoginFailed, 'Inactive user rejected during login');

    // Inactive user token verification
    req = { headers: { authorization: `Bearer ${freshLogin.accessToken}` } };
    res = { status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } };
    nextCalled = false;
    await verifyToken(req, res, () => { nextCalled = true; });
    assert.strictEqual(nextCalled, false, 'Inactive user token must be rejected in verifyToken');
    assert.strictEqual(res.statusCode, 401, 'Inactive user token should return 401');
    console.log('   ✅ Inactive user properly blocked at both login (403) and token verification (401).\n');

    // 11. Cleanup test database
    console.log('11. Cleaning up test data...');
    const cleanupUsers = await User.find({ email: /@testauth\.com$/ }).select('_id');
    const cleanupIds = cleanupUsers.map(u => u._id);
    if (cleanupIds.length > 0) {
      await RefreshToken.deleteMany({ userId: { $in: cleanupIds } });
      await User.deleteMany({ _id: { $in: cleanupIds } });
    }
    await disconnectMongoDB();
    console.log('   ✅ Cleaned up and disconnected.\n');

    console.log('🎉 ALL AUTH TESTS PASSED PERFECTLY!\n');
    process.exit(0);
  } catch (error) {
    console.error('❌ Test failed with error:', error);
    try { await disconnectMongoDB(); } catch (e) {}
    process.exit(1);
  }
}

runTests();
