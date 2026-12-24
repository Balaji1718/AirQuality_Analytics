const mongoose = require('mongoose');

let isConnected = false;
let connectionPromise = null;
let listenersAttached = false;

/**
 * Connect to MongoDB using Mongoose.
 * Reuses an existing connection or in-flight promise (serverless-safe).
 * Fails gracefully without crashing the server if MONGODB_URI is missing or unreachable.
 */
async function connectMongoDB() {
  if (isMongoConnected()) {
    return true;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  const uri = process.env.MONGODB_URI;

  if (!uri) {
    console.warn('⚠️ MONGODB_URI is not set. MongoDB authentication features will be unavailable (503 Service Unavailable). Air Quality services remain fully operational.');
    isConnected = false;
    return false;
  }

  if (!listenersAttached) {
    listenersAttached = true;
    mongoose.connection.on('error', (err) => {
      console.error('❌ MongoDB runtime error:', err.message);
      isConnected = false;
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('⚠️ MongoDB connection lost.');
      isConnected = false;
    });

    mongoose.connection.on('reconnected', () => {
      console.log('🔄 MongoDB reconnected.');
      isConnected = true;
    });
  }

  connectionPromise = mongoose.connect(uri, {
    maxPoolSize: process.env.VERCEL ? 5 : 10,
    serverSelectionTimeoutMS: process.env.VERCEL ? 8000 : 15000,
    socketTimeoutMS: 45000,
  })
    .then((conn) => {
      isConnected = conn.connection.readyState === 1;
      console.log(`✅ MongoDB connected successfully to database: "${conn.connection.name}"`);
      return isConnected;
    })
    .catch((err) => {
      console.error('❌ Failed to connect to MongoDB:', err.message);
      isConnected = false;
      return false;
    })
    .finally(() => {
      connectionPromise = null;
    });

  return connectionPromise;
}

/**
 * Returns whether MongoDB connection is currently healthy and open.
 */
function isMongoConnected() {
  return isConnected && mongoose.connection.readyState === 1;
}

/**
 * Gracefully close the MongoDB connection.
 */
async function disconnectMongoDB() {
  if (mongoose.connection.readyState !== 0) {
    try {
      await mongoose.disconnect();
      isConnected = false;
      console.log('🔌 MongoDB connection closed gracefully.');
    } catch (err) {
      console.error('Error disconnecting MongoDB:', err.message);
    }
  }
}

module.exports = {
  connectMongoDB,
  isMongoConnected,
  disconnectMongoDB,
  mongoose
};
