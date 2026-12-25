import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CREATE_AIR_QUALITY_DATA_SQL,
  UPSERT_AIR_QUALITY_DATA_SQL,
  ensureAirQualityTable,
  runCollection,
  validateObservation,
} from "../../scripts/collect_data.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

test("SQL contract matches server/db.js air_quality_data schema", () => {
  assert.match(CREATE_AIR_QUALITY_DATA_SQL, /CREATE TABLE IF NOT EXISTS air_quality_data/i);
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /INSERT INTO air_quality_data/i);
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /ON CONFLICT \(city, recorded_hour\)/i);
  assert.doesNotMatch(UPSERT_AIR_QUALITY_DATA_SQL, /air_quality_readings/i);
});

test("ensureAirQualityTable executes CREATE TABLE IF NOT EXISTS air_quality_data", async () => {
  const executed = [];
  await ensureAirQualityTable({
    async query(sql) {
      executed.push(sql);
    },
  });
  assert.equal(executed.length, 1);
  assert.match(executed[0], /air_quality_data/);
});

test("runCollection uses OpenAQ v3 coordinates + sensorsId mapping and preserves UTC timestamp", async () => {
  const queries = [];
  const requests = [];
  const mockDb = {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: [{ id: 1 }] };
    },
  };
  const mockFetch = async (url, options = {}) => {
    requests.push({ url, headers: options.headers || {} });
    if (url.includes("/v3/locations?coordinates=")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            results: [
              {
                id: 8118,
                name: "ITO, Delhi",
                country: { code: "IN", name: "India" },
                coordinates: { latitude: 28.6286, longitude: 77.241 },
                sensors: [
                  { id: 5001, parameter: { id: 2, name: "pm25" } },
                  { id: 5002, parameter: { id: 1, name: "pm10" } },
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
            {
              sensorsId: 5001,
              value: 68.4,
              datetime: { utc: "2026-12-25T06:00:00Z" },
              coordinates: { latitude: 28.6286, longitude: 77.241 },
            },
            {
              sensorsId: 5002,
              value: 112.0,
              datetime: { utc: "2026-12-25T06:00:00Z" },
              coordinates: { latitude: 28.6286, longitude: 77.241 },
            },
          ],
        };
      },
    };
  };

  const results = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["Delhi"],
    openaqApiKey: "mock-openaq-v3-key",
  });

  assert.equal(requests.length, 2);
  assert.equal(requests[0].headers["X-API-Key"], "mock-openaq-v3-key");
  assert.match(requests[0].url, /coordinates=28\.6139,77\.209&radius=25000/);
  assert.doesNotMatch(requests[0].url, /\?city=/);
  assert.deepEqual(results, [
    {
      city: "Delhi",
      status: "stored",
      data_source: "OpenAQ v3",
      recorded_at: "2026-12-25T06:00:00.000Z",
    },
  ]);
  assert.equal(queries.length, 1);
  assert.equal(queries[0].params[5], 68.4);
  assert.equal(queries[0].params[6], 112.0);
  assert.equal(queries[0].params[13], "OpenAQ v3");
  assert.equal(queries[0].params[14], "2026-12-25T06:00:00.000Z");
});

test("runCollection rejects missing OPENAQ_API_KEY", async () => {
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
});

test("runCollection skips incorrect/distant stations without storing", async () => {
  const queries = [];
  const mockDb = {
    async query(sql, params) {
      queries.push({ sql, params });
    },
  };
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return {
        results: [
          {
            id: 9999,
            coordinates: { latitude: 10.0, longitude: 10.0 },
            sensors: [{ id: 1, parameter: { name: "pm25" } }],
          },
        ],
      };
    },
  });

  const results = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["Delhi"],
    openaqApiKey: "mock-key",
  });

  assert.deepEqual(results, [{ city: "Delhi", status: "no_matching_station", code: undefined }]);
  assert.equal(queries.length, 0);
});

test("runCollection handles empty measurements and invalid JSON responses safely", async () => {
  const queries = [];
  const mockDb = {
    async query(sql, params) {
      queries.push({ sql, params });
    },
  };
  let call = 0;
  const mockFetch = async (url) => {
    call++;
    if (url.includes("/v3/locations?coordinates=")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            results: [
              {
                id: 8118,
                coordinates: { latitude: 28.62, longitude: 77.24 },
                sensors: [{ id: 5001, parameter: { name: "pm25" } }],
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
        return call === 2 ? { results: [] } : null;
      },
    };
  };

  const r1 = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["Delhi"],
    openaqApiKey: "mock-key",
  });
  assert.deepEqual(r1, [{ city: "Delhi", status: "no_data", code: undefined }]);
  assert.equal(queries.length, 0);
});

test("validateObservation rejects missing timestamp or empty pollutants", () => {
  assert.throws(
    () =>
      validateObservation({
        city: "Delhi",
        data_source: "OpenAQ v3",
        recorded_at: null,
        pollutants: { pm25: 10 },
      }),
    /original recorded_at/
  );
  assert.throws(
    () =>
      validateObservation({
        city: "Delhi",
        data_source: "OpenAQ v3",
        recorded_at: "2026-12-25T06:00:00Z",
        pollutants: {},
      }),
    /no valid pollutant/
  );
});

test("auto-collect.yml maps OPENAQ_API_KEY and DATABASE_URL secrets", () => {
  const wf = fs.readFileSync(
    path.join(repoRoot, ".github/workflows/auto-collect.yml"),
    "utf8"
  );
  assert.match(wf, /OPENAQ_API_KEY:\s*\$\{\{\s*secrets\.OPENAQ_API_KEY\s*\}\}/);
  assert.match(wf, /DATABASE_URL:\s*\$\{\{\s*secrets\.DATABASE_URL\s*\}\}/);
  assert.match(wf, /collect_data\.js/);
});
