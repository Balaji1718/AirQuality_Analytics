const mongoose = require('mongoose');

let isConnected = false;

/**
 * Connect to MongoDB using Mongoose.
 * Fails gracefully without crashing the server if MONGODB_URI is missing or unreachable.
 */
async function connectMongoDB() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    console.warn('⚠️ MONGODB_URI is not set. MongoDB authentication features will be unavailable (503 Service Unavailable). Air Quality services remain fully operational.');
    isConnected = false;
    return false;
  }

  try {
    const conn = await mongoose.connect(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 15000,
      socketTimeoutMS: 45000,
    });

    isConnected = conn.connection.readyState === 1;
    console.log(`✅ MongoDB connected successfully to database: "${conn.connection.name}"`);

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

    return true;
  } catch (err) {
    console.error('❌ Failed to connect to MongoDB:', err.message);
    isConnected = false;
    return false;
  }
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
