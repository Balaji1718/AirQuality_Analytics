import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CREATE_AIR_QUALITY_DATA_SQL,
  UPSERT_AIR_QUALITY_DATA_SQL,
  ensureAirQualityTable,
  normalizePollutantUnit,
  runCollection,
  validateObservation,
} from "../../scripts/collect_data.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const FIXED_NOW = new Date("2026-12-25T07:00:00Z");

test("SQL contract uses COALESCE on conflict so null fields never erase existing values", () => {
  assert.match(CREATE_AIR_QUALITY_DATA_SQL, /CREATE TABLE IF NOT EXISTS air_quality_data/i);
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /ON CONFLICT \(city, recorded_hour\)/i);
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /aqi = COALESCE\(EXCLUDED\.aqi, air_quality_data\.aqi\)/i);
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /temperature = COALESCE\(EXCLUDED\.temperature, air_quality_data\.temperature\)/i);
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /humidity = COALESCE\(EXCLUDED\.humidity, air_quality_data\.humidity\)/i);
});

test("conflict update simulation preserves existing non-null AQI, temperature, and humidity", async () => {
  const row = {
    city: "Delhi",
    aqi: 145,
    pm25: 50.0,
    temperature: 24.5,
    humidity: 60.0,
  };
  const mockDb = {
    async query(_sql, params) {
      const incoming = {
        aqi: params[4],
        pm25: params[5],
        temperature: params[11],
        humidity: params[12],
      };
      row.aqi = incoming.aqi ?? row.aqi;
      row.pm25 = incoming.pm25 ?? row.pm25;
      row.temperature = incoming.temperature ?? row.temperature;
      row.humidity = incoming.humidity ?? row.humidity;
      return { rows: [row] };
    },
  };
  const mockFetch = async (url) => {
    if (url.includes("/v3/locations?coordinates=")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            results: [
              {
                id: 8118,
                country: { name: "India" },
                coordinates: { latitude: 28.6286, longitude: 77.241 },
                sensors: [{ id: 5001, parameter: { name: "pm25", units: "µg/m³" } }],
              },
            ],
          };
        },
      };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          results: [
            { sensorsId: 5001, value: 68.4, datetime: { utc: "2026-12-25T06:30:00Z" } },
          ],
        };
      },
    };
  };

  await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["Delhi"],
    openaqApiKey: "mock-key",
    now: FIXED_NOW,
  });

  assert.equal(row.pm25, 68.4);
  assert.equal(row.aqi, 145);
  assert.equal(row.temperature, 24.5);
  assert.equal(row.humidity, 60.0);
});

test("normalizePollutantUnit converts mg/m3 to ug/m3 and rejects incompatible units", () => {
  assert.equal(normalizePollutantUnit("pm25", 0.05, "mg/m³"), 50);
  assert.equal(normalizePollutantUnit("co", 1500, "µg/m³"), 1.5);
  assert.throws(
    () => normalizePollutantUnit("pm25", 25, "°C"),
    /Incompatible unit/
  );
});

test("runCollection skips stale readings and preserves fresh sensorsId measurements", async () => {
  const queries = [];
  const mockDb = {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: [{ id: 1 }] };
    },
  };
  const mockFetch = async (url) => {
    if (url.includes("/v3/locations?coordinates=")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            results: [
              {
                id: 8118,
                country: { name: "India" },
                coordinates: { latitude: 28.6286, longitude: 77.241 },
                sensors: [
                  { id: 5001, parameter: { name: "pm25", units: "µg/m³" } },
                  { id: 5002, parameter: { name: "pm10", units: "µg/m³" } },
                ],
              },
            ],
          };
        },
      };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          results: [
            { sensorsId: 5001, value: 68.4, datetime: { utc: "2026-12-25T06:00:00Z" } },
            { sensorsId: 5002, value: 200.0, datetime: { utc: "2026-12-20T00:00:00Z" } },
          ],
        };
      },
    };
  };

  const results = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["Delhi"],
    openaqApiKey: "mock-key",
    now: FIXED_NOW,
    maxAgeHours: 24,
  });

  assert.equal(results[0].status, "stored");
  assert.equal(queries[0].params[5], 68.4);
  assert.equal(queries[0].params[6], null);
  assert.deepEqual(results[0].field_provenance, { pm25: "OpenAQ v3" });
});

test("validateObservation rejects stale timestamps", () => {
  assert.throws(
    () =>
      validateObservation(
        {
          city: "Delhi",
          data_source: "OpenAQ v3",
          recorded_at: "2026-12-20T00:00:00Z",
          pollutants: { pm25: 10 },
        },
        { now: FIXED_NOW, maxAgeHours: 24 }
      ),
    /Stale observation rejected/
  );
});

test("runCollection handles genuinely rejected invalid JSON responses", async () => {
  const mockDb = { async query() {} };
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      throw new SyntaxError("Unexpected token < in JSON");
    },
  });

  const results = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["Delhi"],
    openaqApiKey: "mock-key",
    now: FIXED_NOW,
  });

  assert.deepEqual(results, [{ city: "Delhi", status: "invalid_response", code: undefined }]);
});

test("runCollection rejects missing OPENAQ_API_KEY and distant stations", async () => {
  await assert.rejects(
    () =>
      runCollection({
        db: { async query() {} },
        fetcher: async () => ({}),
        cities: ["Delhi"],
        openaqApiKey: "",
      }),
    /OPENAQ_API_KEY/
  );

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        results: [
          {
            id: 9999,
            coordinates: { latitude: 10.0, longitude: 10.0 },
            sensors: [{ id: 1, parameter: { name: "pm25", units: "µg/m³" } }],
          },
        ],
      };
    },
  });
  const res = await runCollection({
    db: { async query() {} },
    fetcher: mockFetch,
    cities: ["Delhi"],
    openaqApiKey: "mock-key",
    now: FIXED_NOW,
  });
  assert.deepEqual(res, [{ city: "Delhi", status: "no_matching_station", code: undefined }]);
});

test("ensureAirQualityTable and auto-collect.yml contract check", async () => {
  const executed = [];
  await ensureAirQualityTable({ async query(sql) { executed.push(sql); } });
  assert.match(executed[0], /air_quality_data/);

  const wf = fs.readFileSync(
    path.join(repoRoot, ".github/workflows/auto-collect.yml"),
    "utf8"
  );
  assert.match(wf, /OPENAQ_API_KEY:\s*\$\{\{\s*secrets\.OPENAQ_API_KEY\s*\}\}/);
  assert.match(wf, /DATABASE_URL:\s*\$\{\{\s*secrets\.DATABASE_URL\s*\}\}/);
});
