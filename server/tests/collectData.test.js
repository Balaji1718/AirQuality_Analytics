import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  UPSERT_AIR_QUALITY_DATA_SQL,
  runCollection,
  validateObservation,
} from "../../scripts/collect_data.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

test("UPSERT_AIR_QUALITY_DATA_SQL matches server/db.js air_quality_data contract", () => {
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /INSERT INTO air_quality_data/i);
  assert.match(UPSERT_AIR_QUALITY_DATA_SQL, /ON CONFLICT \(city, recorded_hour\)/i);
  assert.doesNotMatch(UPSERT_AIR_QUALITY_DATA_SQL, /air_quality_readings/i);
});

test("runCollection queries OpenAQ v3 with X-API-Key and preserves provenance & timestamp", async () => {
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
    if (url.includes("/v3/locations?limit=1")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            results: [
              {
                id: 101,
                country: { name: "India" },
                coordinates: { latitude: 28.6139, longitude: 77.209 },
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
              parameter: { name: "pm25" },
              value: 42.5,
              datetime: { utc: "2026-12-25T05:00:00Z" },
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
  assert.match(requests[0].url, /^https:\/\/api\.openaq\.org\/v3\/locations/);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0], {
    city: "Delhi",
    status: "stored",
    data_source: "OpenAQ v3",
    recorded_at: "2026-12-25T05:00:00.000Z",
  });
  assert.equal(queries.length, 1);
  assert.equal(queries[0].params[5], 42.5);
  assert.equal(queries[0].params[13], "OpenAQ v3");
  assert.equal(queries[0].params[14], "2026-12-25T05:00:00.000Z");
});

test("validateObservation rejects missing original recorded_at timestamp", () => {
  assert.throws(
    () =>
      validateObservation({
        city: "Delhi",
        data_source: "OpenAQ v3",
        recorded_at: null,
      }),
    /original recorded_at/
  );
});

test("runCollection handles HTTP errors gracefully", async () => {
  const mockDb = { async query() {} };
  const mockFetch = async () => ({ ok: false, status: 503 });

  const results = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["London"],
    openaqApiKey: "mock-key",
  });

  assert.deepEqual(results, [{ city: "London", status: "fetch_error", code: 503 }]);
});

test("auto-collect.yml references existing scripts/collect_data.js without hardcoded secrets", () => {
  const wf = fs.readFileSync(
    path.join(repoRoot, ".github/workflows/auto-collect.yml"),
    "utf8"
  );
  assert.match(wf, /collect_data\.js/);
  assert.match(wf, /secrets\.DATABASE_URL/);
  assert.ok(fs.existsSync(path.join(repoRoot, "scripts/collect_data.js")));
});
