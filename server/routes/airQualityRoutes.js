const express = require('express');
const airQualityController = require('../controllers/airQualityController');

const router = express.Router();

/**
 * Air Quality Data Routes
 * Mounted at /api
 */

// Core Air Quality Measurements & Search
router.post('/hybrid-measurements', airQualityController.getHybridMeasurements);
router.get('/current', airQualityController.getCurrentAirQuality);
router.post('/measurements', airQualityController.getMeasurements);
router.get('/air/:city', airQualityController.getAirLegacy);
router.get('/search-city/:name', airQualityController.searchCity);

// Historical Data & Availability
router.get('/historical', airQualityController.getHistoricalAirQuality);
router.get('/data-availability', airQualityController.getDataAvailability);
router.get('/valid-dates/:city', airQualityController.getValidDates);

// Manual Collection / Store
router.post('/store', airQualityController.storeAirQuality);

module.exports = router;
