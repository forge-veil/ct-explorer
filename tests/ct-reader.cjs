const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const ctx = vm.createContext({ AbortSignal, assert, console });
for (const f of ["ct-data", "ct-reader"])
  vm.runInContext(fs.readFileSync("web/" + f + ".js", "utf8"), ctx);

async function verify() {
  const op = ctSnapshot.operators[0];
  const classic = { kind: "RFC 6962", raw: op.logs[1] },
    modern = { kind: "Static CT", raw: op.tiled_logs[0] };
  assert.match(sourceURL(modern, 256000256, 1), /tile\/data\/x001\/x000\/001$/);
  assert.match(sourceURL(classic, 32, 32), /get-entries\?start=32&end=63$/);
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.mode, "same-origin");
    return {
      ok: true,
      status: 200,
      json: async () => [{ Index: 32 }, { Index: 33 }],
    };
  };
  const result = await requestEntries(classic, 32, 32);
  assert.equal(result[1].Index, 33);
  assert.deepEqual(calls, [
    "/ct-api/entry/google_argon2026h2?index=32&count=32",
  ]);
  for (const [log, format] of [
    [classic, "json"],
    [modern, "tile"],
  ]) {
    const file = { size: 120 };
    globalThis.fetch = async (url, options) => {
      assert.equal(
        url,
        "/ct-api/decode?format=" + format + "&index=257&count=1",
      );
      assert.equal(options.method, "POST");
      assert.equal(options.headers["Content-Type"], "application/octet-stream");
      assert.equal(options.body, file);
      return { ok: true, status: 200, json: async () => [{ Index: 257 }] };
    };
    assert.equal((await requestEntries(log, 257, 1, file))[0].Index, 257);
    await assert.rejects(
      requestEntries(log, 0, 1, { size: (8 << 20) + 1 }),
      /8 MiB/,
    );
  }
  let trace;
  const request = () =>
    requestEntries(classic, 0, 1, null, (message) => (trace = message));
  globalThis.fetch = async () => {
    throw Error("down");
  };
  await assert.rejects(request(), /No readable HTTP response/);
  assert.match(trace, /ct-api\/entry/);
  globalThis.fetch = async () => ({
    ok: false,
    status: 502,
    text: async () => "Log returned HTTP 416",
  });
  await assert.rejects(request(), (err) => err.retrySingle === true);
  globalThis.fetch = async () => ({ ok: false, status: 404 });
  await assert.rejects(request(), /No bundled endpoint/);
  assert.match(trace, /CT API · HTTP 404/);
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ Index: 0 }),
  });
  assert.equal((await request())[0].Index, 0);

  let prompts = 0,
    uploads = 0,
    reloads = 0;
  const elements = {
    verifyBrowser: {
      showModal() {
        this.open = true;
        prompts++;
      },
      close() {
        this.open = false;
      },
    },
    verifyReload: {},
    verifyLater: {},
  };
  globalThis.document = { getElementById: (id) => elements[id] };
  globalThis.location = {
    reload() {
      reloads++;
    },
  };
  globalThis.fetch = async (url, options) => {
    if (options.method === "POST") uploads++;
    return {
      status: 403,
      headers: { get: (key) => (key === "cf-mitigated" ? "challenge" : null) },
    };
  };
  await Promise.all([
    assert.rejects(
      requestEntries(modern, 257, 1, { size: 12 }),
      VerificationRequired,
    ),
    assert.rejects(request(), VerificationRequired),
  ]);
  assert.equal(prompts, 1);
  assert.equal(reloads, 0);
  elements.verifyLater.onclick();
  await assert.rejects(request(), VerificationRequired);
  assert.equal(prompts, 2);
  assert.equal(elements.verifyReload.href, "/ct-api/browser-check");
  elements.verifyReload.onclick();
  globalThis.fetch = async () => ({
    status: 403,
    clone: () => ({
      text: async () =>
        "<!DOCTYPE html><html><head><title>Just a moment...</title>",
    }),
  });
  await assert.rejects(
    requestEntries(modern, 257, 1, { size: 12 }),
    VerificationRequired,
  );
  assert.equal(elements.verifyReload.href, "/ct-api/browser-check");
  elements.verifyLater.onclick();
  elements.locate = { open: true };
  elements.lookupClearance = { hidden: true };
  await assert.rejects(request(), VerificationRequired);
  assert.equal(elements.lookupClearance.hidden, false);
  elements.locate.open = false;
  elements.issuerClearance = { hidden: true };
  await assert.rejects(ctFetch("/ct-api/website-config", {}, elements.issuerClearance), VerificationRequired);
  assert.equal(elements.issuerClearance.hidden, false);
  assert.equal(prompts, 3);
  assert.equal(elements.verifyBrowser.open, false);
  assert.equal(reloads, 0);
  assert.equal(uploads, 1);
}
vm.runInContext("(" + verify.toString() + ")()", ctx).then(() =>
  console.log("CT entry and import requests passed"),
);
