/**
 * Scheduled air-quality data collection script for AirQuality_Analytics.
 * Exports runCollection() for offline unit testing with mocked db/fetcher.
 */

export async function runCollection({
  db,
  fetcher = globalThis.fetch,
  cities = ["Delhi", "Mumbai", "London", "New York"],
  waqiToken = process.env.WAQI_TOKEN || "",
} = {}) {
  if (!db || typeof db.query !== "function") {
    throw new Error("Database client with query() is required");
  }
  if (typeof fetcher !== "function") {
    throw new Error("fetch implementation is required");
  }

  const results = [];
  for (const city of cities) {
    const url = waqiToken
      ? `https://api.waqi.info/feed/${encodeURIComponent(city)}/?token=${encodeURIComponent(waqiToken)}`
      : `https://api.openaq.org/v2/latest?city=${encodeURIComponent(city)}&limit=1`;

    const res = await fetcher(url);
    if (!res.ok) {
      results.push({ city, status: "fetch_error", code: res.status });
      continue;
    }
    const payload = await res.json();
    const aqi = payload?.data?.aqi ?? payload?.results?.[0]?.measurements?.[0]?.value ?? null;
    if (aqi === null || Number.isNaN(Number(aqi))) {
      results.push({ city, status: "no_data" });
      continue;
    }

    await db.query(
      "INSERT INTO air_quality_readings (city, aqi, recorded_at) VALUES ($1, $2, NOW())",
      [city, Number(aqi)]
    );
    results.push({ city, status: "stored", aqi: Number(aqi) });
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
