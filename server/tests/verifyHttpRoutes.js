const assert = require('assert');
const http = require('http');

require('dotenv').config();

const { connectMongoDB, disconnectMongoDB } = require('../config/mongodb');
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

async function runHttpTests() {
  console.log('🌐 Starting Phase 2 HTTP Route Integration Tests...\n');

  let server;
  try {
    // 1. Connect to Mongo
    await connectMongoDB();

    // Clean test collection safely
    const testUsersBefore = await User.find({ email: /@httptest\.com$/ }).select('_id');
    const userIdsBefore = testUsersBefore.map(u => u._id);
    if (userIdsBefore.length > 0) {
      await RefreshToken.deleteMany({ userId: { $in: userIdsBefore } });
      await User.deleteMany({ _id: { $in: userIdsBefore } });
    }

    // Start Express app on dynamic port (0)
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    console.log(`✅ Test server running on ${baseUrl}\n`);

    // 2. Verify Air Quality endpoint remains fully operational
    console.log('2. Testing existing Air Quality endpoint (GET /api/collection-status)...');
    const aqRes = await makeRequest(baseUrl, '/api/collection-status');
    assert.strictEqual(aqRes.statusCode, 200, 'Air Quality endpoint must return 200');
    assert.strictEqual(aqRes.data.status, 'Always Active');
    console.log('   ✅ Air Quality endpoint GET /api/collection-status returned 200 and expected payload.\n');

    // 3. Test Registration via HTTP POST /api/auth/register
    console.log('3. Testing POST /api/auth/register...');
    const regRes = await makeRequest(baseUrl, '/api/auth/register', 'POST', {
      email: 'Alice.Smith@HttpTest.com',
      password: 'Password1234!',
      name: 'Alice Smith'
    });
    assert.strictEqual(regRes.statusCode, 201, 'Registration must return 201');
    assert.strictEqual(regRes.data.success, true);
    assert.strictEqual(regRes.data.user.email, 'alice.smith@httptest.com');
    assert.strictEqual(regRes.data.user.passwordHash, undefined, 'passwordHash must never be exposed');
    console.log('   ✅ HTTP Registration succeeded with 201 Created and safe user object.\n');

    // 4. Test Duplicate Registration via HTTP
    console.log('4. Testing Duplicate Registration via HTTP (POST /api/auth/register)...');
    const dupRes = await makeRequest(baseUrl, '/api/auth/register', 'POST', {
      email: 'alice.smith@httptest.com',
      password: 'AnotherPassword1234!',
      name: 'Alice Fake'
    });
    assert.strictEqual(dupRes.statusCode, 409, 'Duplicate registration must return 409 Conflict');
    console.log('   ✅ Duplicate registration rejected with 409 Conflict.\n');

    // 5. Test Login via HTTP POST /api/auth/login
    console.log('5. Testing POST /api/auth/login...');
    const loginRes = await makeRequest(baseUrl, '/api/auth/login', 'POST', {
      email: 'alice.smith@httptest.com',
      password: 'Password1234!'
    });
    assert.strictEqual(loginRes.statusCode, 200, 'Login must return 200');
    assert.ok(loginRes.data.accessToken, 'Must return accessToken');
    assert.ok(loginRes.data.refreshToken, 'Must return refreshToken');
    assert.strictEqual(loginRes.data.user.passwordHash, undefined, 'passwordHash must never be exposed');

    const accessToken = loginRes.data.accessToken;
    const refreshToken = loginRes.data.refreshToken;
    console.log('   ✅ Login returned 200 with JWT access and refresh tokens.\n');

    // 6. Test GET /api/auth/me without token -> 401
    console.log('6. Testing GET /api/auth/me (Unauthenticated)...');
    const meNoTokenRes = await makeRequest(baseUrl, '/api/auth/me');
    assert.strictEqual(meNoTokenRes.statusCode, 401, 'Must reject with 401 when no token provided');
    console.log('   ✅ Unauthenticated /me returned 401 Unauthorized.\n');

    // 7. Test GET /api/auth/me with valid Bearer token -> 200
    console.log('7. Testing GET /api/auth/me (Authenticated)...');
    const meValidRes = await makeRequest(baseUrl, '/api/auth/me', 'GET', null, {
      Authorization: `Bearer ${accessToken}`
    });
    assert.strictEqual(meValidRes.statusCode, 200, 'Must return 200 for valid token');
    assert.strictEqual(meValidRes.data.user.email, 'alice.smith@httptest.com');
    assert.strictEqual(meValidRes.data.user.passwordHash, undefined);
    console.log('   ✅ Authenticated /me returned 200 with current user.\n');

    // 8. Test Refresh Token Rotation via HTTP POST /api/auth/refresh
    console.log('8. Testing POST /api/auth/refresh (Rotation)...');
    const refreshRes = await makeRequest(baseUrl, '/api/auth/refresh', 'POST', {
      refreshToken
    });
    assert.strictEqual(refreshRes.statusCode, 200, 'Refresh must return 200');
    assert.ok(refreshRes.data.accessToken, 'Must return new accessToken');
    assert.ok(refreshRes.data.refreshToken, 'Must return new refreshToken');
    assert.notStrictEqual(refreshRes.data.refreshToken, refreshToken, 'Rotated token must differ');

    const newAccessToken = refreshRes.data.accessToken;
    const newRefreshToken = refreshRes.data.refreshToken;
    console.log('   ✅ Token rotation returned 200 with new token pair.\n');

    // 9. Test Reuse of old rotated refresh token -> 401
    console.log('9. Testing old refresh token reuse rejection...');
    const reuseRes = await makeRequest(baseUrl, '/api/auth/refresh', 'POST', {
      refreshToken
    });
    assert.strictEqual(reuseRes.statusCode, 401, 'Reused old token must return 401');
    console.log('   ✅ Old refresh token reuse rejected with 401.\n');

    // 10. Test Logout via HTTP POST /api/auth/logout
    console.log('10. Testing POST /api/auth/logout...');
    const logoutRes = await makeRequest(baseUrl, '/api/auth/logout', 'POST', {
      refreshToken: newRefreshToken
    }, {
      Authorization: `Bearer ${newAccessToken}`
    });
    assert.strictEqual(logoutRes.statusCode, 200, 'Logout must return 200');
    assert.strictEqual(logoutRes.data.success, true);
    console.log('   ✅ Logout returned 200 and revoked refresh token.\n');

    // 11. Test Refresh after logout -> 401
    console.log('11. Testing refresh after logout...');
    const afterLogoutRes = await makeRequest(baseUrl, '/api/auth/refresh', 'POST', {
      refreshToken: newRefreshToken
    });
    assert.strictEqual(afterLogoutRes.statusCode, 401, 'Logged out refresh token must return 401');
    console.log('   ✅ Logged out refresh token rejected with 401.\n');

    // Cleanup test users and tokens safely
    const testUsersAfter = await User.find({ email: /@httptest\.com$/ }).select('_id');
    const userIdsAfter = testUsersAfter.map(u => u._id);
    if (userIdsAfter.length > 0) {
      await RefreshToken.deleteMany({ userId: { $in: userIdsAfter } });
      await User.deleteMany({ _id: { $in: userIdsAfter } });
    }
    server.close();
    await disconnectMongoDB();

    console.log('🎉 ALL HTTP ROUTE & REGRESSION TESTS PASSED PERFECTLY!\n');
    process.exit(0);
  } catch (err) {
    console.error('❌ HTTP Test failed:', err);
    if (server) server.close();
    try { await disconnectMongoDB(); } catch (e) {}
    process.exit(1);
  }
}

runHttpTests();
