/**
 * Scheduled air-quality data collection script for AirQuality_Analytics.
 * Aligns with server/db.js (air_quality_data table, ON CONFLICT (city, recorded_hour))
 * and uses authenticated OpenAQ v3 (X-API-Key) or WAQI.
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
  const headers = { "X-API-Key": openaqApiKey };
  const locRes = await fetcher(
    `${baseUrl}/locations?limit=1&city=${encodeURIComponent(city)}`,
    { headers }
  );
  if (!locRes.ok) {
    return { status: "fetch_error", code: locRes.status };
  }
  const locJson = await locRes.json();
  const loc = locJson?.results?.[0];
  if (!loc || !loc.id) {
    return { status: "no_data" };
  }

  const latestRes = await fetcher(`${baseUrl}/locations/${loc.id}/latest`, { headers });
  if (!latestRes.ok) {
    return { status: "fetch_error", code: latestRes.status };
  }
  const latestJson = await latestRes.json();
  const measurements = latestJson?.results || [];
  if (measurements.length === 0) {
    return { status: "no_data" };
  }

  const pollutants = {};
  let latestTimestamp = null;
  for (const m of measurements) {
    const param = String(m?.parameter?.name || m?.parameter || "").toLowerCase();
    if (param in POLLUTANT_LIMITS && m?.value !== undefined) {
      pollutants[param] = m.value;
    }
    const ts = m?.datetime?.utc || m?.datetime || null;
    if (ts && (!latestTimestamp || new Date(ts) > new Date(latestTimestamp))) {
      latestTimestamp = ts;
    }
  }

  return {
    status: "ok",
    observation: {
      city,
      country: loc?.country?.name || loc?.country?.code || "Unknown",
      latitude: loc?.coordinates?.latitude ?? null,
      longitude: loc?.coordinates?.longitude ?? null,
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
    const summary = await runCollection({ db: pool });
    console.log("Collection summary:", JSON.stringify(summary));
  } finally {
    await pool.end();
  }
}
