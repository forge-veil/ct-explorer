const assert = require("node:assert/strict");
async function test() {
  const { plan, advance } = await import("../../cloudflare/backfill.mjs");
  const { route } = await import("../../cloudflare/route.mjs");
  const now = Date.UTC(2026, 11, 21, 16);
  const logs = ["a", "b", "c", "d"].map((Name, i) => ({
    Name,
    ID: Name,
    Operator: i < 2 ? "same" : Name,
  }));
  const planned = plan(now, logs);
  assert.equal(planned.start, Date.UTC(2026, 8, 21));
  assert.equal(planned.end, Date.UTC(2026, 11, 21));
  assert.equal(planned.total, 91 * 2 * 4);
  assert.equal(plan(Date.UTC(2024, 4, 31), logs).start, Date.UTC(2024, 1, 29));
  let state,
    alarm,
    calls = [];
  const storage = {
    get: async () => structuredClone(state),
    put: async (k, v) => {
      state = structuredClone(v);
    },
    setAlarm: async (at) => {
      alarm = at;
    },
  };
  const objects = new Map();
  const bucket = {
    put: async (k, v) => objects.set(k, v),
    get: async (k) => (objects.has(k) ? new Response(objects.get(k)) : null),
    list: async ({ prefix }) => ({
      objects: [...objects.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) => ({ key })),
    }),
  };
  const sample = async ({ Name, Start }) => {
    if (!Name) return logs;
    calls.push(Name);
    return {
      ID: Name,
      Start,
      Rows: Array.from({ length: 45 }, (_, Index) => ({
        Index,
        Kind: "Precertificate",
        Issuer: "CN=Let's Encrypt",
        Names: ["abc.test", "unrelated.test"],
        Timestamp: new Date(Start + Index * 600000).toISOString(),
        IssuerPath: [{ Name: "Archived CA", Fingerprint: "issuer" }],
        IssuanceHash: "issuance-" + Index,
        DER: "raw",
        Leaf: "raw",
      })),
      Hours: [6, 6, 6, 6, 6, 6, 6, 3, 0, 0, 0, 0],
      Probes: 5,
    };
  };
  await advance(storage, bucket, sample, now);
  assert.deepEqual(calls, ["a", "c", "d"]);
  assert.equal(state.done, 3);
  assert.equal(state.hours, 24);
  assert.ok(alarm && state.bytes > 0);
  const start = planned.end - 43200000;
  const env = {
    CT_INDEX: bucket,
    READS: { limit: async () => ({ success: true }) },
    UPLOADS: { limit: async () => ({ success: true }) },
  };
  const url = "https://ct-explorer.app/ct-api/history";
  const query = {
    day: new Date(start).toISOString().slice(0, 10),
    terms: ["issuer:let's encrypt", "type:precert"],
    mode: "",
    scope: { a: 0 },
  };
  const search = (options = {}) => {
    const body = JSON.stringify({ ...query, ...options });
    return route(
      new Request(url, {
        method: "POST",
        body,
        headers: {
          Origin: "https://ct-explorer.app",
          "Content-Type": "application/json",
          "Content-Length": String(Buffer.byteLength(body)),
        },
      }),
      env,
    );
  };
  const days = async () =>
    (
      await route(new Request("https://ct-explorer.app/ct-api/index?days"), env)
    ).json();
  assert.deepEqual(await days(), [query.day]);
  const issuers = (day, offset = 0) => route(new Request(
    "https://ct-explorer.app/ct-api/issuers?day=" + day + "&offset=" + offset,
  ), env);
  assert.equal((await issuers("../secret")).status, 400);
  assert.equal((await issuers("2026-02-30")).status, 400);
  assert.equal((await issuers(query.day, -1)).status, 400);
  const archived = await (await issuers(query.day)).json();
  assert.equal(archived.rows.length, 135);
  assert.equal(archived.next, null);
  assert.ok(archived.rows.some(row => row.log === "a" && row.IssuanceHash === "issuance-0"
    && row.IssuerPath[0].Name === "Archived CA"));
  assert.ok(!JSON.stringify(archived).includes("raw"));
  const first = await (await search()).json();
  assert.equal(first.total, 45);
  assert.equal(first.results.length, 40);
  assert.equal(first.results[0].row.Index, 44);
  assert.ok(!JSON.stringify(first).includes("unrelated.test"));
  assert.ok(!JSON.stringify(first).includes("raw"));
  const second = await (
    await search({ cursor: first.results.at(-1).order })
  ).json();
  assert.deepEqual(
    second.results.map((r) => r.row.Index),
    [4, 3, 2, 1, 0],
  );
  assert.equal((await search({ day: "../secret" })).status, 400);
  assert.equal((await search({ terms: [] })).status, 400);
  assert.equal((await route(new Request(url), env)).status, 405);
  assert.equal((await (await search({ terms: ["missing"] })).json()).total, 0);
  assert.equal(
    (
      await (
        await search({ terms: ["name:log", "dns:abc.test"], scope: { a: 1 } })
      ).json()
    ).total,
    45,
  );
  assert.equal(
    (await route(new Request("https://ct-explorer.app/internal/backfill"), env))
      .status,
    404,
  );
  assert.ok([...objects.keys()].every((k) => k.startsWith("ct-history/v1/")));
  const live = String(start + 86400000);
  await bucket.put(
    "ct-index/v1/catalog.json",
    JSON.stringify({ snapshots: [live] }),
  );
  await bucket.put(
    "ct-index/v1/" + live + ".json",
    JSON.stringify({
      pages: [
        {
          id: "a",
          rows: [
            {
              Index: 5,
              Kind: "Certificate",
              Serial: "ab",
              Names: ["live.test"],
              Timestamp: new Date(+live).toISOString(),
            },
          ],
        },
      ],
    }),
  );
  const liveDay = new Date(+live).toISOString().slice(0, 10);
  assert.deepEqual(await days(), [liveDay, query.day]);
  assert.equal(
    (await (await search({ day: liveDay, terms: ["serial:00ab"] })).json())
      .total,
    1,
  );
  const ids = Array.from({length: 5}, (_, i) => String(+live + i));
  for (const id of ids.slice(1))
    await bucket.put("ct-index/v1/" + id + ".json", JSON.stringify({
      pages: [{ id: "a", rows: [{ Index: +id, DER: "raw", Leaf: "raw" }] }],
    }));
  await bucket.put("ct-index/v1/catalog.json", JSON.stringify({ snapshots: ids }));
  const page = await (await issuers(liveDay)).json();
  assert.equal(page.rows.length, 4);
  assert.equal(page.next, 4);
  assert.ok(page.rows.some(row => row.Names?.[0] === "live.test"));
  assert.ok(!JSON.stringify(page).includes("raw"));
  const last = await (await issuers(liveDay, page.next)).json();
  assert.equal(last.rows.length, 1);
  assert.equal(last.next, null);
  // Resume at the last remaining window and handle a transient failure.
  state.queue = [{ ...state.queue[0], next: state.start }];
  await advance(
    storage,
    bucket,
    async () => {
      throw Error("operator unavailable");
    },
    now,
  );
  assert.equal(state.done, 3);
  assert.equal(state.queue[0].retries, 1);
  alarm = null;
  await advance(storage, bucket, sample, now + 360000);
  assert.equal(state.done, 4);
  assert.equal(state.queue.length, 0);
  assert.equal(alarm, null);
  await advance(
    storage,
    bucket,
    async () => assert.fail("restarted"),
    now + 86400000,
  );
  assert.equal(state.end, planned.end);
  console.log(
    "Historical samples, window, resume and private archive routing passed",
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
