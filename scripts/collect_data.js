/**
 * Scheduled air-quality data collection script for AirQuality_Analytics.
 * Aligns with server/db.js (air_quality_data table, ON CONFLICT (city, recorded_hour))
 * and uses authenticated OpenAQ v3 (coordinates + sensorsId mapping).
 */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { coerceNumber } = require("../server/utils/normalize");
const { findIndianCity, isWithinCityBounds } = require("../server/utils/locationValidator");

const POLLUTANT_LIMITS = {
  pm25: { min: 0, max: 1000 },
  pm10: { min: 0, max: 1000 },
  no2: { min: 0, max: 500 },
  so2: { min: 0, max: 500 },
  co: { min: 0, max: 100 },
  o3: { min: 0, max: 500 },
};

const CITY_COORDINATES = {
  delhi: { lat: 28.6139, lon: 77.209, country: "India" },
  mumbai: { lat: 19.076, lon: 72.8777, country: "India" },
  london: { lat: 51.5074, lon: -0.1278, country: "United Kingdom" },
  "new york": { lat: 40.7128, lon: -74.006, country: "United States" },
};

export const CREATE_AIR_QUALITY_DATA_SQL = `
  CREATE TABLE IF NOT EXISTS air_quality_data (
    id SERIAL PRIMARY KEY,
    city VARCHAR(100),
    country VARCHAR(100),
    latitude DECIMAL(9,6),
    longitude DECIMAL(9,6),
    aqi INTEGER,
    pm25 DECIMAL(10,2),
    pm10 DECIMAL(10,2),
    no2 DECIMAL(10,2),
    so2 DECIMAL(10,2),
    co DECIMAL(10,2),
    o3 DECIMAL(10,2),
    temperature DECIMAL(5,2),
    humidity DECIMAL(5,2),
    data_source VARCHAR(50),
    recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    recorded_hour TIMESTAMP GENERATED ALWAYS AS (DATE_TRUNC('hour', recorded_at)) STORED
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_city_recorded_hour
  ON air_quality_data (city, recorded_hour);
  CREATE INDEX IF NOT EXISTS idx_city_recorded_at ON air_quality_data (city, recorded_at DESC);
  CREATE INDEX IF NOT EXISTS idx_recorded_at ON air_quality_data (recorded_at DESC);
`;

export async function ensureAirQualityTable(db) {
  if (!db || typeof db.query !== "function") {
    throw new Error("Database client with query() is required");
  }
  await db.query(CREATE_AIR_QUALITY_DATA_SQL);
}

export function resolveCityTarget(city) {
  const indian = findIndianCity(city);
  if (indian) {
    return {
      city: indian.canonical,
      country: "India",
      lat: indian.coordinates.lat,
      lon: indian.coordinates.lon,
    };
  }
  const known = CITY_COORDINATES[String(city || "").trim().toLowerCase()];
  if (known) {
    return {
      city: String(city).trim(),
      country: known.country,
      lat: known.lat,
      lon: known.lon,
    };
  }
  return null;
}

export function isStationNearTarget(stationCoords, targetCoords, maxDegDelta = 0.5) {
  const lat = coerceNumber(stationCoords?.latitude);
  const lon = coerceNumber(stationCoords?.longitude);
  if (lat === null || lon === null) return false;
  return (
    Math.abs(lat - targetCoords.lat) <= maxDegDelta &&
    Math.abs(lon - targetCoords.lon) <= maxDegDelta
  );
}

export function validateObservation(obs) {
  if (!obs || !obs.city) {
    throw new Error("Observation must include city");
  }
  if (!obs.data_source) {
    throw new Error("Observation must include data_source provenance");
  }
  const recordedAt = new Date(obs.recorded_at);
  if (!obs.recorded_at || !Number.isFinite(recordedAt.getTime())) {
    throw new Error("Only observations with valid original recorded_at timestamps may be stored");
  }

  let normalizedCity = obs.city;
  let normalizedCountry = obs.country || "Unknown";
  let lat = coerceNumber(obs.latitude);
  let lon = coerceNumber(obs.longitude);

  const indianCity = findIndianCity(obs.city);
  if (indianCity) {
    normalizedCity = indianCity.canonical;
    normalizedCountry = "India";
    if (lat === null || lon === null || !isWithinCityBounds(lat, lon, indianCity)) {
      lat = indianCity.coordinates.lat;
      lon = indianCity.coordinates.lon;
    }
  }

  const pollutants = {};
  for (const [key, limits] of Object.entries(POLLUTANT_LIMITS)) {
    const val = coerceNumber(obs.pollutants?.[key]);
    if (val !== null && Number.isFinite(val) && val >= limits.min && val <= limits.max) {
      pollutants[key] = val;
    }
  }
  if (Object.keys(pollutants).length === 0) {
    throw new Error("Observation contains no valid pollutant measurements");
  }

  const rawAqi = coerceNumber(obs.aqi);
  const aqi = rawAqi !== null && rawAqi >= 0 && rawAqi <= 500 ? Math.round(rawAqi) : null;

  return {
    city: normalizedCity,
    country: normalizedCountry,
    latitude: lat,
    longitude: lon,
    aqi,
    pm25: pollutants.pm25 ?? null,
    pm10: pollutants.pm10 ?? null,
    no2: pollutants.no2 ?? null,
    so2: pollutants.so2 ?? null,
    co: pollutants.co ?? null,
    o3: pollutants.o3 ?? null,
    temperature: coerceNumber(obs.weather?.temperature),
    humidity: coerceNumber(obs.weather?.humidity),
    data_source: obs.data_source,
    recorded_at: recordedAt.toISOString(),
  };
}

export const UPSERT_AIR_QUALITY_DATA_SQL = `
  INSERT INTO air_quality_data (
    city, country, latitude, longitude, aqi, pm25, pm10, no2, so2, co, o3,
    temperature, humidity, data_source, recorded_at
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
  ON CONFLICT (city, recorded_hour)
  DO UPDATE SET
    country = EXCLUDED.country,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude,
    aqi = EXCLUDED.aqi,
    pm25 = EXCLUDED.pm25,
    pm10 = EXCLUDED.pm10,
    no2 = EXCLUDED.no2,
    so2 = EXCLUDED.so2,
    co = EXCLUDED.co,
    o3 = EXCLUDED.o3,
    temperature = EXCLUDED.temperature,
    humidity = EXCLUDED.humidity,
    data_source = EXCLUDED.data_source,
    recorded_at = EXCLUDED.recorded_at
  RETURNING id, city, country, latitude, longitude, data_source, recorded_at
`;

export async function fetchOpenAqV3City({
  city,
  fetcher = globalThis.fetch,
  openaqApiKey = process.env.OPENAQ_API_KEY || "",
  baseUrl = "https://api.openaq.org/v3",
}) {
  if (!openaqApiKey) {
    throw new Error("OPENAQ_API_KEY is required for OpenAQ v3");
  }
  const target = resolveCityTarget(city);
  if (!target) {
    return { status: "unsupported_city" };
  }

  const headers = { "X-API-Key": openaqApiKey };
  const locRes = await fetcher(
    `${baseUrl}/locations?coordinates=${target.lat},${target.lon}&radius=25000&limit=10`,
    { headers }
  );
  if (!locRes.ok) {
    return { status: "fetch_error", code: locRes.status };
  }

  let locJson;
  try {
    locJson = await locRes.json();
  } catch {
    return { status: "invalid_response" };
  }
  if (!locJson || !Array.isArray(locJson.results)) {
    return { status: "invalid_response" };
  }

  const matchedLoc = locJson.results.find(
    (loc) =>
      loc?.id &&
      Array.isArray(loc.sensors) &&
      loc.sensors.length > 0 &&
      isStationNearTarget(loc.coordinates, target)
  );
  if (!matchedLoc) {
    return { status: "no_matching_station" };
  }

  const sensorParamById = new Map();
  for (const sensor of matchedLoc.sensors) {
    const paramName = String(sensor?.parameter?.name || "").toLowerCase();
    if (sensor?.id !== undefined && paramName) {
      sensorParamById.set(sensor.id, paramName);
    }
  }

  const latestRes = await fetcher(`${baseUrl}/locations/${matchedLoc.id}/latest`, { headers });
  if (!latestRes.ok) {
    return { status: "fetch_error", code: latestRes.status };
  }

  let latestJson;
  try {
    latestJson = await latestRes.json();
  } catch {
    return { status: "invalid_response" };
  }
  if (!latestJson || !Array.isArray(latestJson.results)) {
    return { status: "invalid_response" };
  }
  if (latestJson.results.length === 0) {
    return { status: "no_data" };
  }

  const pollutants = {};
  let latestTimestamp = null;
  for (const m of latestJson.results) {
    const param = sensorParamById.get(m?.sensorsId);
    if (param && param in POLLUTANT_LIMITS && m?.value !== undefined) {
      pollutants[param] = m.value;
    }
    const ts = m?.datetime?.utc || null;
    if (ts && (!latestTimestamp || new Date(ts) > new Date(latestTimestamp))) {
      latestTimestamp = ts;
    }
  }

  if (Object.keys(pollutants).length === 0 || !latestTimestamp) {
    return { status: "no_data" };
  }

  return {
    status: "ok",
    observation: {
      city: target.city,
      country: matchedLoc?.country?.name || target.country,
      latitude: matchedLoc?.coordinates?.latitude ?? target.lat,
      longitude: matchedLoc?.coordinates?.longitude ?? target.lon,
      pollutants,
      data_source: "OpenAQ v3",
      recorded_at: latestTimestamp,
    },
  };
}

export async function runCollection({
  db,
  fetcher = globalThis.fetch,
  cities = ["Delhi", "Mumbai", "London", "New York"],
  openaqApiKey = process.env.OPENAQ_API_KEY || "",
} = {}) {
  if (!db || typeof db.query !== "function") {
    throw new Error("Database client with query() is required");
  }
  if (typeof fetcher !== "function") {
    throw new Error("fetch implementation is required");
  }
  if (!openaqApiKey) {
    throw new Error("OPENAQ_API_KEY is required for OpenAQ v3");
  }

  const results = [];
  for (const city of cities) {
    const fetched = await fetchOpenAqV3City({ city, fetcher, openaqApiKey });
    if (fetched.status !== "ok") {
      results.push({ city, status: fetched.status, code: fetched.code });
      continue;
    }

    const validated = validateObservation(fetched.observation);
    const values = [
      validated.city,
      validated.country,
      validated.latitude,
      validated.longitude,
      validated.aqi,
      validated.pm25,
      validated.pm10,
      validated.no2,
      validated.so2,
      validated.co,
      validated.o3,
      validated.temperature,
      validated.humidity,
      validated.data_source,
      validated.recorded_at,
    ];
    await db.query(UPSERT_AIR_QUALITY_DATA_SQL, values);
    results.push({
      city: validated.city,
      status: "stored",
      data_source: validated.data_source,
      recorded_at: validated.recorded_at,
    });
  }
  return results;
}

const isCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("collect_data.js");

if (isCli) {
  const dbUrl = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL;
  if (!dbUrl) {
    console.error("DATABASE_URL / NEON_DATABASE_URL is not configured.");
    process.exit(1);
  }
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({
    connectionString: dbUrl,
    ssl: { rejectUnauthorized: false },
  });
  try {
    await ensureAirQualityTable(pool);
    const summary = await runCollection({ db: pool });
    console.log("Collection summary:", JSON.stringify(summary));
  } finally {
    await pool.end();
  }
}
