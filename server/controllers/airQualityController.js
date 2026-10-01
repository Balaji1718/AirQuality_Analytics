const airQualityService = require('../services/airQualityService');

/**
 * Controller for Air Quality Data domain
 */

// GET /api/current
async function getCurrentAirQuality(req, res, next) {
  try {
    const { city, limitStations = 20 } = req.query;
    if (!city) {
      return res.status(400).json({ error: "City parameter is required" });
    }
    const result = await airQualityService.getCurrentData(city, limitStations);
    return res.json(result);
  } catch (err) {
    console.error('Error fetching current data:', err.message);
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: 'Failed to fetch current air quality data',
      details: err.message
    });
  }
}

// POST /api/hybrid-measurements
async function getHybridMeasurements(req, res, next) {
  try {
    const body = req.body || {};
    const cityName = (body.city || body.state || body.country || "").trim();
    if (!cityName) {
      return res.status(400).json({ error: "city is required" });
    }
    const result = await airQualityService.getHybridMeasurements(body);
    return res.json(result);
  } catch (err) {
    console.error('Error in hybrid measurements:', err.message);
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: "Multi-API request failed",
      details: err.message
    });
  }
}

// GET /api/historical
async function getHistoricalAirQuality(req, res, next) {
  try {
    const { city } = req.query;
    if (!city) {
      return res.status(400).json({ error: "City parameter is required for historical data" });
    }
    const result = await airQualityService.getHistoricalData(req.query);
    return res.json(result);
  } catch (err) {
    console.error('Error fetching historical data:', err.message);
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: "Failed to fetch historical data",
      details: err.message
    });
  }
}

// GET /api/data-availability
async function getDataAvailability(req, res, next) {
  try {
    const result = await airQualityService.getDataAvailability();
    return res.json(result);
  } catch (err) {
    console.error('Error fetching data availability:', err.message);
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: "Failed to fetch data availability information",
      details: err.message
    });
  }
}

// GET /api/valid-dates/:city
async function getValidDates(req, res, next) {
  try {
    const city = req.params.city;
    if (!city) {
      return res.status(400).json({ error: "City parameter is required" });
    }
    const result = await airQualityService.getValidDates(city);
    return res.json(result);
  } catch (err) {
    console.error('Error fetching valid dates:', err.message);
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: "Failed to fetch valid dates",
      details: err.message
    });
  }
}

// GET /api/search-city/:name
async function searchCity(req, res, next) {
  try {
    const name = req.params.name || "";
    const result = await airQualityService.searchCity(name);
    return res.json(result);
  } catch (err) {
    console.error('Search city error:', err.message);
    const status = err.statusCode || err.response?.status || 500;
    if (status === 404) {
      return res.status(404).json({
        error: err.message,
        suggestion: err.suggestion || null
      });
    }
    return res.status(status).json({ error: err.response?.data || err.message || "Internal server error" });
  }
}

// GET /api/air/:city
async function getAirLegacy(req, res, next) {
  try {
    const city = req.params.city || "";
    const result = await airQualityService.getAirLegacy(city);
    return res.json(result);
  } catch (err) {
    console.error('Air legacy error:', err.message);
    const status = err.statusCode || err.response?.status || 500;
    return res.status(status).json({ error: err.message || err.response?.data || "Internal server error" });
  }
}

// POST /api/measurements
async function getMeasurements(req, res, next) {
  try {
    const body = req.body || {};
    const cityName = (body.city || "").trim();
    if (!cityName) {
      return res.status(400).json({ error: "city is required" });
    }
    const result = await airQualityService.getMeasurements(body);
    return res.json(result);
  } catch (err) {
    console.error('Measurements error:', err.message);
    const status = err.statusCode || 500;
    return res.status(status).json({ error: err.message || "Failed to fetch measurements" });
  }
}

// POST /api/store
async function storeAirQuality(req, res, next) {
  try {
    console.log(`🔄 Manual data collection triggered`);
    const autoFetchFn = req.app.get('autoFetchAndStore');
    if (!autoFetchFn) {
      return res.status(500).json({
        success: false,
        error: 'Collector function not available on server'
      });
    }
    const result = await autoFetchFn();
    if (result && result.success) {
      return res.json({
        success: true,
        message: result.message,
        successCount: result.successCount,
        totalCities: result.totalCities,
        onlineSuccessCount: result.onlineSuccessCount,
        offlineGeneratedCount: result.offlineGeneratedCount,
        timestamp: new Date().toISOString(),
        collection_type: 'multi_source'
      });
    } else {
      return res.status(500).json({
        success: false,
        error: 'Failed to collect and store data',
        message: result?.message,
        timestamp: new Date().toISOString()
      });
    }
  } catch (error) {
    console.error('❌ Manual storage error:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error during manual storage',
      details: error.message,
      timestamp: new Date().toISOString()
    });
  }
}

module.exports = {
  getCurrentAirQuality,
  getHybridMeasurements,
  getHistoricalAirQuality,
  getDataAvailability,
  getValidDates,
  searchCity,
  getAirLegacy,
  getMeasurements,
  storeAirQuality
};
