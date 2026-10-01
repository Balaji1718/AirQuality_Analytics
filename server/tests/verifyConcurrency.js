const assert = require('assert');
require('dotenv').config();

const { connectMongoDB, disconnectMongoDB, isMongoConnected } = require('../config/mongodb');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const authService = require('../services/authService');

async function testConcurrencyAndProductionSecrets() {
  console.log('🧪 Starting Concurrency & Production Secrets Verification Suite...\n');

  try {
    // Connect to database
    await connectMongoDB();
    assert.strictEqual(isMongoConnected(), true, 'MongoDB must be connected');

    // ==========================================
    // 1. Test Production Secret Enforcement (FIX 2)
    // ==========================================
    console.log('1. Testing Production Secret Guards (Fix 2)...');
    const originalEnv = process.env.NODE_ENV;
    const originalAccess = process.env.JWT_ACCESS_SECRET;
    const originalRefresh = process.env.JWT_REFRESH_SECRET;

    // Simulate production with missing access secret
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_ACCESS_SECRET;

    let accessFailed = false;
    try {
      authService.getJwtAccessSecret();
    } catch (err) {
      accessFailed = true;
      assert.ok(err.message.includes('FATAL CONFIGURATION ERROR'), 'Must throw fatal configuration error');
    }
    assert.ok(accessFailed, 'Missing JWT_ACCESS_SECRET in production must throw');

    // Simulate production with missing refresh secret
    process.env.JWT_ACCESS_SECRET = originalAccess;
    delete process.env.JWT_REFRESH_SECRET;

    let refreshFailed = false;
    try {
      authService.getJwtRefreshSecret();
    } catch (err) {
      refreshFailed = true;
      assert.ok(err.message.includes('FATAL CONFIGURATION ERROR'), 'Must throw fatal configuration error');
    }
    assert.ok(refreshFailed, 'Missing JWT_REFRESH_SECRET in production must throw');

    // Restore environment
    process.env.NODE_ENV = originalEnv;
    process.env.JWT_ACCESS_SECRET = originalAccess;
    process.env.JWT_REFRESH_SECRET = originalRefresh;
    console.log('   ✅ Production secret guard verified: Throws explicit fatal configuration error if secrets are missing in production.\n');

    // ==========================================
    // 2. Test Atomic Refresh Concurrency (FIX 1)
    // ==========================================
    console.log('2. Testing Refresh Token Concurrency Race Condition (Fix 1)...');
    const testEmail = `concurrency_${Date.now()}@breathsmart.test`;
    const testPassword = 'ConcurrencyTestPass123!';

    // Register user
    const userResult = await authService.register({
      email: testEmail,
      password: testPassword,
      name: 'Concurrency Tester'
    });
    const userId = userResult.id;

    // Login to get a valid refresh token
    const loginResult = await authService.login({
      email: testEmail,
      password: testPassword,
      deviceInfo: 'ConcurrencyRunner'
    });
    const sharedRefreshToken = loginResult.refreshToken;

    console.log('   Firing two simultaneous refresh requests with the same token...');
    // Fire two refresh requests simultaneously using Promise.allSettled
    const [res1, res2] = await Promise.allSettled([
      authService.refresh({ refreshToken: sharedRefreshToken, deviceInfo: 'Client-A' }),
      authService.refresh({ refreshToken: sharedRefreshToken, deviceInfo: 'Client-B' })
    ]);

    const results = [res1, res2];
    const fulfilled = results.filter(r => r.status === 'fulfilled');
    const rejected = results.filter(r => r.status === 'rejected');

    // Exactly one request must succeed and exactly one must fail
    assert.strictEqual(fulfilled.length, 1, 'Exactly one concurrent refresh request must succeed');
    assert.strictEqual(rejected.length, 1, 'Exactly one concurrent refresh request must be rejected');

    // Rejected request must have statusCode 401
    const rejectedError = rejected[0].reason;
    assert.strictEqual(rejectedError.statusCode, 401, 'Concurrent rejected request must receive 401 Unauthorized');
    assert.ok(
      rejectedError.message.includes('revoked or is invalid'),
      'Error message must indicate token was revoked or invalid'
    );

    // Fulfilled request must have new valid token pair
    const successPayload = fulfilled[0].value;
    assert.ok(successPayload.accessToken, 'Successful request must receive accessToken');
    assert.ok(successPayload.refreshToken, 'Successful request must receive refreshToken');

    // Verify database state: exactly ONE active (unrevoked) refresh token must exist for this user
    const activeTokens = await RefreshToken.find({ userId, revokedAt: null });
    assert.strictEqual(activeTokens.length, 1, 'Exactly one active refresh token document must exist in database');

    // Verify the original token is marked revoked
    const originalTokenHash = authService.hashToken(sharedRefreshToken);
    const originalDoc = await RefreshToken.findOne({ tokenHash: originalTokenHash });
    assert.ok(originalDoc.revokedAt !== null, 'Original refresh token must be revoked');

    console.log('   ✅ Concurrency verified: Exactly 1 succeeded, exactly 1 received 401, only 1 new active token in DB.\n');

    // ==========================================
    // 3. Cleanup Test Data
    // ==========================================
    console.log('3. Cleaning up temporary test data...');
    await User.deleteOne({ _id: userId });
    await RefreshToken.deleteMany({ userId });
    console.log('   ✅ Cleanup complete.\n');

    await disconnectMongoDB();
    console.log('🎉 ALL CONCURRENCY & FIX TESTS PASSED PERFECTLY!\n');
    process.exit(0);
  } catch (err) {
    console.error('❌ Test failed:', err);
    try { await disconnectMongoDB(); } catch (e) {}
    process.exit(1);
  }
}

testConcurrencyAndProductionSecrets();
