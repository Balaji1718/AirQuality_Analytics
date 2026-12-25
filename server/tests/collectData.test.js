import test from "node:test";
import assert from "node:assert/strict";
import { runCollection } from "../../scripts/collect_data.js";

test("runCollection stores mocked WAQI readings without live DB or network", async () => {
  const inserted = [];
  const mockDb = {
    async query(sql, params) {
      inserted.push({ sql, params });
      return { rowCount: 1 };
    },
  };
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { data: { aqi: 84 } };
    },
  });

  const results = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["Delhi", "Mumbai"],
    waqiToken: "mock-token",
  });

  assert.equal(results.length, 2);
  assert.deepEqual(results, [
    { city: "Delhi", status: "stored", aqi: 84 },
    { city: "Mumbai", status: "stored", aqi: 84 },
  ]);
  assert.equal(inserted.length, 2);
  assert.deepEqual(inserted[0].params, ["Delhi", 84]);
});

test("runCollection handles HTTP errors gracefully without throwing", async () => {
  const mockDb = { async query() {} };
  const mockFetch = async () => ({ ok: false, status: 503 });

  const results = await runCollection({
    db: mockDb,
    fetcher: mockFetch,
    cities: ["London"],
  });

  assert.deepEqual(results, [{ city: "London", status: "fetch_error", code: 503 }]);
});

test("runCollection rejects missing db client", async () => {
  await assert.rejects(() => runCollection({}), /Database client/);
});
