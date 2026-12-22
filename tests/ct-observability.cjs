// Exercise the hosted lookup ID through the real request and activity helpers.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const code = fs.readFileSync("web/ct-locate.js", "utf8");
const ids = [];
const elements = new Map();
function $(id) {
  if (!elements.has(id)) elements.set(id, {
    hidden: true, value: "", setAttribute() {}, focus() {},
  });
  return elements.get(id);
}
let copied;
const ctx = vm.createContext({
  $, hosted: true, crypto: require("node:crypto").webcrypto, performance,
  navigator: { clipboard: { writeText: async text => { copied = text; } } },
  setInterval, clearInterval, URL, esc: String,
  ctFetch: async (path, options) => {
    ids.push(options.headers["X-CT-Lookup-ID"]);
    return Response.json({ Calls: [], Results: [] });
  },
});
vm.runInContext(code.slice(code.indexOf("async function requestLocation(")), ctx);
async function test() {
  const trace = ctx.lookupActivity("website");
  try {
    await ctx.lookupJSON("Browser check settings", "/ct-api/website-config", {}, trace);
    await ctx.lookupJSON("Certificate chain", "/ct-api/website", { method: "POST", headers: {} }, trace);
    await ctx.requestLocation({}, undefined, trace);
    trace.finish();
    $("toggleRequests").onclick();
    assert.equal($("lookupReference").hidden, false);
    await $("copyLookupId").onclick();
    assert.match(copied, /^[a-f0-9-]{36}$/);
    assert.deepEqual(ids, [copied, copied, copied]);
  } finally {
    trace.dispose();
  }
  assert.equal($("lookupId").textContent, "");
  const next = ctx.lookupActivity("certificate");
  assert.notEqual(next.lookupId, copied);
  next.dispose();
  console.log("Hosted lookup correlation and copying passed");
}
test();
