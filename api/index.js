const { app } = require('../server/index');
const { connectMongoDB, isMongoConnected } = require('../server/config/mongodb');

function requiresMongo(req) {
  const url = req.url || '';
  return url.startsWith('/api/auth') || url.startsWith('/api/store');
}

module.exports = async (req, res) => {
  if (requiresMongo(req) && !isMongoConnected()) {
    await connectMongoDB();
  }
  return app(req, res);
};
