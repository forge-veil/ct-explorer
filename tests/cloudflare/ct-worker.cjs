const assert = require("node:assert/strict");
const fs = require("node:fs");
const config = JSON.parse(fs.readFileSync("wrangler.jsonc", "utf8"));
const site = "https://ct-explorer.app";
async function test() {
  const { route } = await import("../../cloudflare/route.mjs");
  assert.equal(config.routes[0].pattern, new URL(site).hostname);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(
    config.containers[0].class_name,
    config.durable_objects.bindings[0].class_name,
  );
  assert.equal(config.observability.logs.head_sampling_rate, 1);
  assert.equal(config.observability.traces.head_sampling_rate, 0.1);
  const events = [];
  const originalLog = console.log;
  console.log = (event, ...args) => {
    if (event?.event) events.push(event);
    else originalLog(event, ...args);
  };
  const lookupId = crypto.randomUUID();
  const seen = [];
  let ok = true,
    calls = 0;
  const env = {
    CT_REVISION: "abc1234",
    EXPLORER: {
      getByName(name) {
        assert.equal(name, "production-abc1234");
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
  const post = { "X-CT-Lookup-ID": lookupId, "X-CT-Request-ID": "spoofed", Origin: site, "Content-Type": "application/json" };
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
  const located = await send("/ct-api/locate", post, "POST");
  assert.equal(located.status, 200);
  assert.equal(located.headers.get("X-CT-Lookup-ID"), lookupId);
  assert.notEqual(located.headers.get("X-CT-Request-ID"), "spoofed");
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
  ok = true;
  const lookup = () => send("/ct-api/website", { ...post, "X-Website-Token": "test-token" }, "POST");
  assert.equal((await lookup()).status, 503);
  let handshakes = 0;
  env.WEBSITE = { getByName(name) {
    assert.equal(name, "website-abc1234");
    return { fetch(request) {
      assert.equal(request.headers.get("X-Website-Token"), null);
      assert.equal(request.headers.get("X-CT-Lookup-ID"), lookupId);
      assert.notEqual(request.headers.get("X-CT-Request-ID"), "spoofed");
      handshakes++;
      return new Response("chain");
    } };
  } };
  env.TURNSTILE_SITE_KEY = "site";
  env.TURNSTILE_SECRET_KEY = "secret";
  assert.equal((await send("/ct-api/website", post, "POST")).status, 403);
  assert.deepEqual(await (await send("/ct-api/website-config")).json(), { sitekey: "site" });
  const clearance = await send("/ct-api/browser-check");
  assert.equal(clearance.status, 200);
  assert.match(await clearance.text(), /Return to the original tab/);
  const originalFetch = globalThis.fetch;
  let check = { success: true, hostname: "wrong.test", action: "website" };
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    // Workers at our compatibility date reject redirect: "error" before I/O.
    assert.equal(options.redirect, "manual");
    assert.equal(options.method, "POST");
    assert.equal(options.body.get("secret"), env.TURNSTILE_SECRET_KEY);
    assert.equal(options.body.get("response"), "test-token");
    if (check instanceof Response) return check;
    if (check instanceof Error) throw check;
    return Response.json(check);
  };
  try {
    assert.equal((await lookup()).status, 403);
    check.hostname = "ct-explorer.app";
    check.action = "other";
    assert.equal((await lookup()).status, 403);
    check = Response.redirect("https://other.test/", 307);
    const redirect = await lookup();
    assert.equal(redirect.status, 503);
    assert.match(redirect.headers.get("X-CT-Turnstile"), /^Failed,[0-9]+$/);
    assert.ok(events.some(e => e.event === "turnstile.failed" &&
      e.reason === "redirect" && e.upstreamStatus === 307));
    check = new Response("not JSON");
    assert.equal((await lookup()).status, 503);
    check = new TypeError("test-token");
    assert.equal((await lookup()).status, 503);
    assert.ok(events.some(e => e.event === "turnstile.failed" && e.reason === "fetch"));
    assert.ok(events.some(e => e.event === "turnstile.failed" && e.reason === "response"));
    assert.equal(handshakes, 0);
    check = { success: true, hostname: "ct-explorer.app", action: "website" };
    const chain = await lookup();
    assert.equal(chain.status, 200);
    assert.equal(chain.headers.get("X-CT-Lookup-ID"), lookupId);
    assert.notEqual(chain.headers.get("X-CT-Request-ID"), located.headers.get("X-CT-Request-ID"));
    assert.match(chain.headers.get("X-CT-Turnstile"), /^Passed,[0-9]+$/);
    assert.equal(await chain.text(), "chain");
    assert.equal(seen.at(-1), "SITE_READS");
    ok = false;
    assert.equal((await lookup()).status, 429);
    assert.equal(handshakes, 1);
    assert.equal(calls, 3);
    ok = true;
    assert.equal((await send("/ct-api/evidence", post, "POST")).status, 200);
    assert.equal(seen.at(-1), "UPLOADS");
    assert.equal((await send("/ct-api/evidence", {...post,Origin:"https://other.test"}, "POST")).status, 403);
    assert.equal((await send("/ct-api/evidence", {...post,"Content-Length":String((8<<20)+1)}, "POST")).status, 413);
    const before = events.length;
    await send("/?source=private-value", { "X-Forwarded-For": "203.0.113.2" });
    await send("/ct.js");
    await send("/ct-api/index?days");
    await send("/ct-api/index?snapshot=private-value");
    await send("/ct-api/history", post, "POST");
    await send("/ct-api/entry/private-value");
    await send("/ct-api/private-value");
    const responses = events.slice(before).filter(e => e.event === "request.response");
    assert.deepEqual(responses.map(e => e.activity), [
      "visit_home", "list_sample_dates", "load_snapshot", "search_history", "browse_entries", "other",
    ]);
    assert.ok(responses.every(e => e.clientIp === "192.0.2.1"));
    // This fixture has no R2 archive. Failed searches still record the activity.
    assert.deepEqual(responses.map(e => e.status), [200, 200, 200, 503, 200, 200]);
    assert.ok(events.some(e => e.activity === "check_website" && e.status === 429 && e.clientIp === "192.0.2.1"));
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
  }
  for (const name of ["turnstile.passed", "turnstile.failed", "request.rejected", "rate_limit.rejected", "request.response"])
    assert.ok(events.some(item => item.event === name && item.lookupId === lookupId), name);
  assert.ok(events.some(item => item.event === "turnstile.failed" && item.reason === "hostname"));
  assert.doesNotMatch(JSON.stringify(events.filter(e => e.event !== "request.response")), /192\.0\.2/);
  assert.doesNotMatch(JSON.stringify(events), /203\.0\.113|private-value|spoofed|secret|test-token|wrong\.test/);
  console.log("CT public routing, website verification and rate limits passed");
}
test();

// Exercise the container bridge without Wrangler or a running container.
async function bridgeTest() {
  const vm = require("node:vm");
  const worker = fs
    .readFileSync("cloudflare/worker.mjs", "utf8")
    .replace(/^import .*;$/gm, "")
    .replace(/^export default .*;$/m, "")
    .replaceAll("export class ", "class ");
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
      assert.equal(req.headers.get("X-CT-Lookup-ID"), group);
      assert.equal(req.headers.get("X-CT-Request-ID"), reqId);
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
  const group = crypto.randomUUID(), reqId = crypto.randomUUID();
  const request = () =>
    new Request(site + "/ct-api/locate", {
      method: "POST",
      body: "{}",
      headers: {
        Origin: site,
        "X-CT-Lookup-ID": group,
        "X-CT-Request-ID": reqId,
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
