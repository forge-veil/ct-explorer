const assert = require("node:assert/strict");
const fs = require("node:fs");
const config = JSON.parse(fs.readFileSync("wrangler.jsonc", "utf8"));
const site = "https://ct-explorer.app";
async function test() {
  const { route } = await import("../cloudflare/route.mjs");
  assert.equal(config.routes[0].pattern, new URL(site).hostname);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(
    config.containers[0].class_name,
    config.durable_objects.bindings[0].class_name,
  );
  const seen = [];
  let ok = true,
    calls = 0;
  const env = {
    EXPLORER: {
      getByName(name) {
        assert.equal(name, "production");
        return {
          fetch(req) {
            calls++;
            return new Response("ok");
          },
        };
      },
    },
  };
  for (const { name } of config.ratelimits)
    env[name] = {
      limit({ key }) {
        seen.push(name);
        assert.equal(key, "ct-explorer.app:192.0.2.1");
        return { success: ok };
      },
    };
  function send(path, headers = {}, method = "GET") {
    return route(
      new Request(new URL(path, site), {
        method,
        headers: { "CF-Connecting-IP": "192.0.2.1", ...headers },
      }),
      env,
    );
  }
  const post = { Origin: site, "Content-Type": "application/json" };
  assert.equal((await send("https://wrong.test/")).status, 403);
  assert.equal(
    (await send("/ct-api/index", { "Sec-Fetch-Site": "cross-site" })).status,
    403,
  );
  assert.equal((await send("/ct-api/locate", {}, "POST")).status, 403);
  assert.equal(
    (
      await send(
        "/ct-api/locate",
        { ...post, Origin: "https://other.test" },
        "POST",
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await send(
        "/ct-api/locate",
        { ...post, "Content-Length": (2 << 20) + 1 },
        "POST",
      )
    ).status,
    413,
  );
  assert.equal((await send("/ct-api/decode", post, "POST")).status, 415);
  assert.equal((await send("/ct-api/index", post, "POST")).status, 405);
  assert.equal(calls, 0);
  assert.equal((await send("/ct-api/index")).status, 200);
  assert.equal((await send("/ct-api/locate", post, "POST")).status, 200);
  assert.equal(
    (
      await send(
        "/ct-api/decode",
        { Origin: site, "Content-Type": "application/octet-stream" },
        "POST",
      )
    ).status,
    200,
  );
  ok = false;
  const rejected = await send("/ct-api/locate", post, "POST");
  assert.equal(rejected.status, 429);
  assert.equal(rejected.headers.get("Retry-After"), "60");
  assert.equal((await send("/")).status, 429);
  assert.equal(calls, 3);
  assert.deepEqual(seen, ["READS", "UPLOADS", "UPLOADS", "UPLOADS", "READS"]);
  console.log("CT public routing and rate limits passed");
}
test();

// Exercise the container bridge without Wrangler or a running container.
async function bridgeTest() {
  const vm = require("node:vm");
  const worker = fs
    .readFileSync("cloudflare/worker.mjs", "utf8")
    .replace(/^import .*;$/gm, "")
    .replace(/^export default .*;$/m, "")
    .replace("export class Explorer", "class Explorer");
  const Explorer = vm.runInNewContext(worker + "\nExplorer", {
    DurableObject: class {
      constructor(ctx) {
        this.ctx = ctx;
      }
    },
    Request,
    URL,
    AbortSignal,
  });
  let starts = 0,
    probes = 0;
  const port = {
    async fetch(req, options) {
      if (req === "http://container/internal/collect") {
        assert.equal(options.method, "POST");
        assert.equal(options.headers["X-CT-Job"], "1800000000000");
        return new Response(null, { status: 202 });
      }
      if (typeof req === "string") {
        probes++;
        return new Response(null);
      }
      assert.equal(req.url, "http://container/ct-api/locate");
      assert.equal(req.headers.get("Origin"), site);
      assert.equal(req.headers.get("Cookie"), null);
      assert.equal(req.headers.get("X-CT-Job"), null);
      assert.equal(req.headers.get("Authorization"), null);
      assert.equal(req.headers.get("X-Forwarded-Host"), null);
      assert.equal(req.headers.get("Content-Type"), "application/json");
      assert.equal(await req.text(), "{}");
      return new Response("ok");
    },
  };
  const container = {
    images: { base: "base" },
    start(opts) {
      starts++;
      this.running = true;
      assert.equal(opts.enableInternet, true);
      assert.equal(opts.env.CT_HOSTED, "true");
    },
    async setInactivityTimeout(ms) {
      assert.equal(ms, 300000);
    },
    getTcpPort(n) {
      assert.equal(n, 8080);
      return port;
    },
  };
  const app = new Explorer({ container });
  const request = () =>
    new Request(site + "/ct-api/locate", {
      method: "POST",
      body: "{}",
      headers: {
        Origin: site,
        Cookie: "example=1",
        "X-CT-Job": "1800000000000",
        Authorization: "example",
        "X-Forwarded-Host": "other.test",
        "Content-Type": "application/json",
      },
    });
  await Promise.all([app.fetch(request()), app.fetch(request())]);
  assert.equal((await app.collect("1800000000000")).status, 202);
  assert.equal(starts, 1);
  assert.equal(probes, 1);
  console.log("CT container forwarding and shared startup passed");
}
bridgeTest();
