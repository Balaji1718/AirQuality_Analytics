const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
require('dotenv').config();

const { connectMongoDB, disconnectMongoDB, isMongoConnected } = require('../config/mongodb');
const { pool, testConnection } = require('../db');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const { app } = require('../index');

function makeRequest(baseUrl, path, method = 'GET', body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch (e) {
          json = data;
        }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data: json
        });
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function verifyRealAtlas() {
  console.log('🌟 [1/6] Verifying Database Connections...');
  
  // 1. Verify MongoDB Atlas
  const mongoOk = await connectMongoDB();
  assert.strictEqual(mongoOk, true, 'MongoDB Atlas connection should succeed');
  assert.strictEqual(isMongoConnected(), true, 'isMongoConnected should be true');
  console.log('   ✅ MongoDB Atlas: Connected & Healthy');

  // 2. Verify PostgreSQL / Neon
  const pgResult = await pool.query('SELECT NOW() as current_time, 1 as active');
  assert.strictEqual(pgResult.rows[0].active, 1, 'PostgreSQL query must return 1');
  console.log('   ✅ PostgreSQL (Neon): Connected & Operational (Time:', pgResult.rows[0].current_time, ')\n');

  // 3. Start local HTTP server
  console.log('🚀 [2/6] Starting Express Test Server on dynamic port...');
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`   ✅ Express running on dynamic port ${port}\n`);

  const testEmail = `atlas_verify_${Date.now()}@breathsmart.test`;
  const testPassword = 'AtlasVerifySecurePass123!';
  let createdUserId = null;

  try {
    // 4. Test Registration against Real Atlas
    console.log('📝 [3/6] Testing POST /api/auth/register against MongoDB Atlas...');
    const regRes = await makeRequest(baseUrl, '/api/auth/register', 'POST', {
      email: testEmail,
      password: testPassword,
      name: 'Atlas Test User'
    });

    assert.strictEqual(regRes.statusCode, 201, 'Registration must return 201 Created');
    assert.strictEqual(regRes.data.success, true);
    assert.ok(regRes.data.user.id, 'User ID must be returned');
    assert.strictEqual(regRes.data.user.email, testEmail.toLowerCase());
    assert.strictEqual(regRes.data.user.role, 'user', 'Default role must be user');
    assert.strictEqual(regRes.data.user.passwordHash, undefined, 'passwordHash must NEVER be returned in response');
    createdUserId = regRes.data.user.id;

    // Verify directly in MongoDB Atlas
    const dbUser = await User.findById(createdUserId).select('+passwordHash');
    assert.ok(dbUser, 'User document must exist in MongoDB Atlas');
    assert.ok(dbUser.passwordHash.startsWith('$2'), 'passwordHash must be stored as bcrypt hash');
    assert.strictEqual(dbUser.tokenVersion, 0, 'tokenVersion must be initialized to 0');
    assert.strictEqual(dbUser.isActive, true, 'isActive must be true');
    console.log('   ✅ Atlas Registration verified: Document created, bcrypt hash stored, no hash leak in API.\n');

    // 5. Test Login
    console.log('🔑 [4/6] Testing POST /api/auth/login...');
    const loginRes = await makeRequest(baseUrl, '/api/auth/login', 'POST', {
      email: testEmail,
      password: testPassword
    });

    assert.strictEqual(loginRes.statusCode, 200, 'Login must return 200 OK');
    assert.strictEqual(loginRes.data.success, true);
    assert.ok(loginRes.data.accessToken, 'accessToken must be returned');
    assert.ok(loginRes.data.refreshToken, 'refreshToken must be returned');
    assert.strictEqual(loginRes.data.user.passwordHash, undefined, 'passwordHash must NOT be returned');

    const accessToken = loginRes.data.accessToken;
    const refreshToken = loginRes.data.refreshToken;

    // Verify RefreshToken document in Atlas
    const expectedHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const storedToken = await RefreshToken.findOne({ tokenHash: expectedHash });
    assert.ok(storedToken, 'RefreshToken must exist in Atlas with SHA-256 hash');
    assert.strictEqual(storedToken.userId.toString(), createdUserId);
    assert.strictEqual(storedToken.revokedAt, null, 'Token must not be revoked');

    // Check that RAW token is NOT stored anywhere in the database
    const rawSearch = await RefreshToken.findOne({ tokenHash: refreshToken });
    assert.strictEqual(rawSearch, null, 'Raw token must NEVER be stored');
    console.log('   ✅ Atlas Login verified: JWT issued, SHA-256 hash stored, raw token shielded.\n');

    // 6. Test GET /api/auth/me
    console.log('👤 [5/6] Testing GET /api/auth/me...');
    const meRes = await makeRequest(baseUrl, '/api/auth/me', 'GET', null, {
      Authorization: `Bearer ${accessToken}`
    });
    assert.strictEqual(meRes.statusCode, 200, 'GET /api/auth/me must return 200');
    assert.strictEqual(meRes.data.user.email, testEmail.toLowerCase());
    assert.strictEqual(meRes.data.user.passwordHash, undefined);
    console.log('   ✅ Authenticated /api/auth/me verified successfully.\n');

    // 7. Test Refresh Token Rotation
    console.log('🔄 Testing POST /api/auth/refresh (Rotation)...');
    const refreshRes = await makeRequest(baseUrl, '/api/auth/refresh', 'POST', {
      refreshToken
    });
    assert.strictEqual(refreshRes.statusCode, 200, 'Refresh must return 200 OK');
    assert.ok(refreshRes.data.accessToken, 'New accessToken must be returned');
    assert.ok(refreshRes.data.refreshToken, 'New refreshToken must be returned');
    assert.notStrictEqual(refreshRes.data.refreshToken, refreshToken, 'Rotated token must differ');

    const newAccessToken = refreshRes.data.accessToken;
    const newRefreshToken = refreshRes.data.refreshToken;

    // Verify old token is marked revoked in Atlas
    const oldTokenDoc = await RefreshToken.findOne({ tokenHash: expectedHash });
    assert.ok(oldTokenDoc.revokedAt !== null, 'Old token must be marked revoked in Atlas');

    // Verify new token exists in Atlas
    const newExpectedHash = crypto.createHash('sha256').update(newRefreshToken).digest('hex');
    const newTokenDoc = await RefreshToken.findOne({ tokenHash: newExpectedHash });
    assert.ok(newTokenDoc, 'New token must exist in Atlas');
    assert.strictEqual(newTokenDoc.revokedAt, null, 'New token must be active');
    console.log('   ✅ Refresh Token Rotation verified: Old revoked, new token active.\n');

    // 8. Test Logout
    console.log('🚪 Testing POST /api/auth/logout...');
    const logoutRes = await makeRequest(baseUrl, '/api/auth/logout', 'POST', {
      refreshToken: newRefreshToken
    }, {
      Authorization: `Bearer ${newAccessToken}`
    });
    assert.strictEqual(logoutRes.statusCode, 200, 'Logout must return 200');
    assert.strictEqual(logoutRes.data.success, true);

    const revokedTokenDoc = await RefreshToken.findOne({ tokenHash: newExpectedHash });
    assert.ok(revokedTokenDoc.revokedAt !== null, 'Token must be revoked in Atlas after logout');
    console.log('   ✅ Logout verified: Refresh token revoked in Atlas.\n');

    // 9. Verify Air Quality endpoints remain operational
    console.log('🌍 [6/6] Verifying Existing Air Quality Endpoints...');
    
    // 9a. /api/collection-status
    const statusRes = await makeRequest(baseUrl, '/api/collection-status');
    assert.strictEqual(statusRes.statusCode, 200, 'collection-status must return 200');
    assert.strictEqual(statusRes.data.status, 'Always Active');
    console.log('   ✅ GET /api/collection-status: Operational (200 OK)');

    // 9b. /api/current?city=Salem
    const currentRes = await makeRequest(baseUrl, '/api/current?city=Salem');
    assert.strictEqual(currentRes.statusCode, 200, 'current endpoint must return 200');
    assert.ok(currentRes.data.city, 'current endpoint must return city data');
    console.log('   ✅ GET /api/current?city=Salem: Operational (200 OK)');

    // 9c. /api/historical?city=Salem&date_from=2025-01-01
    const histRes = await makeRequest(baseUrl, '/api/historical?city=Salem&date_from=2025-01-01');
    assert.strictEqual(histRes.statusCode, 200, 'historical endpoint must return 200');
    console.log('   ✅ GET /api/historical?city=Salem: Operational (200 OK)');

    // 9d. /api/hybrid-measurements
    const hybridRes = await makeRequest(baseUrl, '/api/hybrid-measurements', 'POST', { city: 'Salem' });
    assert.strictEqual(hybridRes.statusCode, 200, 'hybrid-measurements must return 200');
    console.log('   ✅ POST /api/hybrid-measurements: Operational (200 OK)\n');

    console.log('✨ All functional and regression checks PASSED on real Atlas + PostgreSQL!');
  } finally {
    // 10. CLEANUP TEST ACCOUNT
    console.log('🧹 Cleaning up temporary test account from MongoDB Atlas...');
    if (createdUserId) {
      const delUser = await User.deleteOne({ _id: createdUserId });
      const delTokens = await RefreshToken.deleteMany({ userId: createdUserId });
      console.log(`   ✅ Cleanup complete: Deleted ${delUser.deletedCount} user doc and ${delTokens.deletedCount} token docs.`);
    }

    server.close();
    await disconnectMongoDB();
    await pool.end();
  }
}

verifyRealAtlas()
  .then(() => {
    console.log('\n🎉 ALL REAL ATLAS & AIR QUALITY TESTS PASSED COMPLETELY!\n');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\n❌ Verification failed:', err.message);
    process.exit(1);
  });
