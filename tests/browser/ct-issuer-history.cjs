const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const elements = {};
const $ = id => elements[id] ??= {
  value: "", scrollTop: 0, querySelector() {}, setAttribute() {},
  replaceChildren(...options) { this.options = options; },
  add(option) { this.options.push(option); },
};
const local = { log: "a", Index: 1, Issuer: "CN=Local", Names: ["local.test"] };
const historical = {
  log: "a", Index: 2, Kind: "Certificate", Issuer: "CN=Older",
  IssuerPath: [{ Name: "Archived CA", Fingerprint: "ca" }],
  Names: ["old.test", "alias.test"], Timestamp: "2026-10-20T09:00:00Z",
};
const calls = [];
const ctx = vm.createContext({
  $, hosted: true, AbortController, clearTimeout, setTimeout,
  Option: class { constructor(label, value) { this.value = value; } },
  ctGlyph: () => "", esc: String, date: String,
  ctIndex: { async *batches() { yield [local]; } },
  ctFetch: async url => {
    calls.push(url);
    if (url === "/ct-api/index?days") return Response.json(["2026-12-01", "2026-10-20"]);
    if (url.includes("2026-12-01")) return Response.json({ rows: [local, {...local, Index: 3}] });
    if (url.endsWith("offset=0")) return Response.json({ rows: [historical], next: 4 });
    return Response.json({ rows: [historical, {...local, log: "b"}], next: null });
  },
});
vm.runInContext(fs.readFileSync("web/ct-issuers.js", "utf8"), ctx);

async function test() {
  ctx.issuerView.bindWebsite(() => {});
  const logs = [{ raw: { log_id: "a", description: "Log A" } }];
  const source = $("issuerSource");
  source.value = "recent";
  await ctx.issuerView.open(logs);
  assert.match($("issuerPeriod").textContent, /All local dates .*2026-12-01 UTC/);
  assert.equal($("issuerOlder").disabled, false);
  assert.equal($("issuerNewer").disabled, true);
  assert.equal(source.options.at(-1).value, "2026-10-20");
  assert.match($("issuerStatus").textContent, /2 indexed entries/);
  await $("issuerOlder").onclick();
  assert.equal(source.value, "2026-12-01");
  await $("issuerOlder").onclick();
  assert.equal(source.value, "2026-10-20");
  assert.equal($("issuerOlder").disabled, true);
  assert.equal($("issuerThroughLabel").hidden, false);
  assert.match($("issuerPeriod").textContent, /Server samples · 2026-10-20 UTC/);
  assert.match($("issuerRange").textContent, /20 Oct 2026.*09:00:00 UTC/);
  assert.match($("issuerStatus").textContent, /1 indexed entry/);
  assert.match($("issuerOutline").innerHTML, /Archived CA/);
  assert.doesNotMatch($("issuerOutline").innerHTML, /Local/);
  assert.match(calls.at(-1), /offset=4$/);
  $("issuerFilter").value = "alias.test";
  $("issuerFilter").oninput();
  assert.match($("issuerOutline").innerHTML, /old.test/);
  $("issuerCertificates").onclick();
  assert.match($("issuerInfo").innerHTML, /Log A.*#2/);
  await ctx.issuerView.open(logs);
  assert.equal(calls.length, 4);
  source.value = "local";
  $("issuerFilter").value = "";
  await source.onchange();
  assert.match($("issuerOutline").innerHTML, /local.test/);
  assert.equal(calls.length, 4);
  source.value = "2026-10-20";
  await source.onchange();
  $("issuerThrough").value = "2026-12-01";
  await $("issuerThrough").onchange();
  assert.match($("issuerPeriod").textContent, /2026-10-20 to 2026-12-01 UTC · 2 sample days/);
  assert.match($("issuerStatus").textContent, /3 indexed entries/);
  assert.match($("issuerOutline").innerHTML, /old.test/);
  await $("issuerNewer").onclick();
  assert.equal(source.value, "2026-12-01");
  assert.equal($("issuerThrough").value, "");
  assert.equal($("issuerNewer").disabled, true);
  assert.doesNotMatch($("issuerOutline").innerHTML, /old.test/);
  const read = ctx.ctFetch;
  ctx.ctFetch = async url => url.includes("2026-10-20") ? new Response("", {status: 503}) : read(url);
  source.value = "2026-10-20";
  $("issuerThrough").value = "2026-12-01";
  await $("issuerThrough").onchange();
  assert.match($("issuerPeriod").textContent, /Incomplete range · 2026-12-01 UTC · 1 sample day/);
  assert.doesNotMatch($("issuerOutline").innerHTML, /old.test/);
  ctx.ctFetch = async () => new Response("", { status: 503 });
  source.value = "recent";
  await source.onchange();
  assert.match($("issuerStatus").textContent, /History unavailable/);
  assert.match($("issuerOutline").innerHTML, /local.test/);
  let finish, signal;
  ctx.ctFetch = (_, options) => new Promise(resolve => {
    signal = options.signal;
    finish = resolve;
  });
  source.value = "2026-10-20";
  const pending = source.onchange();
  source.value = "local";
  await source.onchange();
  assert.ok(signal.aborted);
  finish(Response.json({ rows: [historical] }));
  await pending;
  assert.doesNotMatch($("issuerOutline").innerHTML, /old.test/);
  console.log("Issuer history, paging, filters, deduplication and cancellation passed");
}
test().catch(error => { console.error(error); process.exitCode = 1; });
