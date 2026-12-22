const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

class Bucket {
  objects = new Map();
  revision = 0;
  async get(key) {
    const data = this.objects.get(key);
    return (
      data && {
        body: data.body,
        httpEtag: data.tag,
        json: () => JSON.parse(data.body),
      }
    );
  }
  async put(key, body, options) {
    const old = this.objects.get(key);
    if (options) {
      if (this.fail) throw Error("catalog unavailable");
      const h = options.onlyIf;
      if (old ? h.get("If-Match") !== old.tag : h.get("If-None-Match") !== "*")
        return null;
    }
    this.objects.set(key, { body, tag: '"' + ++this.revision + '"' });
    return {};
  }
  async list({ prefix }) {
    return {
      objects: [...this.objects.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key })),
    };
  }
  async delete(keys) {
    for (const key of keys) this.objects.delete(key);
  }
}

async function test() {
  const { route } = await import("../cloudflare/route.mjs");
  const { refresh } = await import("../cloudflare/snapshots.mjs");
  const bucket = new Bucket();
  const base = 1800000000000;
  const now = base + 3600000;
  let calls = 0;
  let fail = false;
  const env = {
    CT_REVISION: "abc1234",
    CT_INDEX: bucket,
    READS: { limit: async () => ({ success: true }) },
    EXPLORER: {
      getByName: (name) => ({
        collect: async (id) => {
          assert.equal(name, "production-abc1234");
          calls++;
          if (fail) return new Response(null, { status: 503 });
          if (calls === 1) return new Response(null, { status: 202 });
          return Response.json({
            total: 1,
            done: 1,
            failed: 0,
            records: 2,
            heads: { log: { size: 10, at: +id } },
            pages: [
              {
                id: "log",
                rows: [
                  { Index: 1, DER: "excluded", Leaf: "excluded" },
                  { Index: +id },
                ],
              },
            ],
          });
        },
      }),
    },
  };
  const fetch = (path) =>
    route(new Request(new URL(path, "https://ct-explorer.app")), env);
  const catalog = async () => (await fetch("/ct-api/index?after=0")).json();
  const run = (scheduledTime) => refresh({ scheduledTime }, env);
  assert.equal((await fetch("/internal/collect")).status, 404);
  assert.equal((await fetch("/ct-api/index?snapshot=../secret")).status, 400);
  assert.deepEqual((await catalog()).snapshots, []);
  globalThis.scheduler = { wait: async (ms) => assert.equal(ms, 5000) };
  await run(base);
  await run(base);
  assert.equal(calls, 2);
  fail = true;
  await assert.rejects(run(now), /collection failed/);
  fail = false;
  bucket.fail = true;
  await assert.rejects(run(now), /catalog unavailable/);
  assert.deepEqual((await catalog()).snapshots, [String(base)]);
  bucket.fail = false;
  await run(now);
  assert.deepEqual((await catalog()).snapshots, [String(now), String(base)]);
  assert.deepEqual((await catalog()).headHistory.map(run => run.heads.log.at), [base, now]);
  assert.deepEqual((await (await fetch("/ct-api/index?snapshot=" + now)).json()).heads.log, { size: 10, at: now });
  assert.deepEqual((await catalog()).daily.log, [[now, 10]]);
  assert.ok(!JSON.stringify([...bucket.objects.values()]).includes("excluded"));
  // Only the bucket remains accessible after the container goes away.
  delete env.EXPLORER;
  const downloaded = [];
  const browser = vm.createContext({
    logs: [{ raw: { log_id: "log" } }],
    analyticsView: { changed() {} },
    fetch(path) {
      if (path.includes("snapshot=")) downloaded.push(path.split("=")[1]);
      return fetch(path);
    },
  });
  const source = fs
    .readFileSync("web/ct-search.js", "utf8")
    .split("globalThis.ctIndex =")[0];
  browser.ctSnapshot = { operators: [] };
  vm.runInContext(fs.readFileSync("web/ct-reader.js", "utf8"), browser);
  vm.runInContext(source, browser);
  const index = browser.certificateIndex();
  const sync = (history) =>
    browser.syncStartupIndex(
      index,
      () => {},
      new AbortController().signal,
      history,
    );
  await sync(false);
  assert.deepEqual(downloaded, [String(now)]);
  await sync(true);
  await sync(true);
  assert.deepEqual(downloaded, [String(now), String(base)]);
  for await (const rows of index.batches()) assert.equal(rows.length, 3);
  await index.prune(now);
  assert.deepEqual([...(await index.synced())], [String(now)]);
  for await (const rows of index.batches())
    assert.deepEqual(Array.from(rows, row => row.Index), [1, now]);
  await index.save({ raw: { log_id: "log" } }, [{ Index: 1 }]);
  await sync(true);
  await index.prune(now + 1);
  for await (const rows of index.batches())
    assert.deepEqual(Array.from(rows, row => row.Index), [1]);
  await index.clear();
  await sync(true);
  assert.equal(downloaded.length, 5);

  const history = Array.from({ length: 168 }, (_, i) =>
    String(now - i * 3600000),
  );
  const old = history.at(-1);
  const manifest = "ct-index/v1/catalog.json";
  await bucket.put(manifest, JSON.stringify({
    snapshots: history,
    daily: { log: [[base - 370 * 86400000, 2], [base - 90 * 86400000, 7]] },
  }));
  await bucket.put("ct-index/v1/" + old + ".json", "{}");
  env.EXPLORER = {
    getByName: () => ({
      collect: async () =>
        Response.json({
          total: 1,
          done: 1,
          records: 1,
          pages: [{ id: "log", rows: [{ Index: 3 }] }],
        }),
    }),
  };
  await run(now + 3600000);
  assert.equal((await catalog()).snapshots.length, 168);
  assert.deepEqual((await catalog()).daily.log, [[base - 90 * 86400000, 7]]);
  assert.equal((await fetch("/ct-api/index?snapshot=" + old)).status, 404);
  console.log("R2 snapshot publication, retention and browser catch-up passed");
}
test();
