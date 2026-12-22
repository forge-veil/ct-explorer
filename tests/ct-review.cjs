const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const elements = {};
const $ = (id) => (elements[id] ??= { hidden: true, setAttribute(key, value) { this[key] = value; } });
const ctx = vm.createContext({
  $,
  AbortController,
  AbortSignal,
  Response,
  date: (x) => x,
  esc: (x) => String(x).replaceAll("<", "&lt;"),
});
vm.runInContext(fs.readFileSync("web/ct-review.js", "utf8"), ctx);
const { embeddedPolicy, issueHistory, issuanceChanges, evidenceBundle } = ctx;
const from = Date.parse("2025-01-01T00:00:00Z");
const cert = (days, offset = -1000) => ({
  From: new Date(from).toISOString(),
  Until: new Date(from + days * 86400000 + offset).toISOString(),
  DNS: ["example.org"],
  Issuer: { CommonName: "CA" },
  Fingerprint: "cert",
  PublicKeyHash: "key",
});
const makeLog = (log_id, state = "usable") => ({
  log_id,
  description: log_id,
  state: { [state]: { timestamp: "2025-01-02T00:00:00Z" } },
});
const a = makeLog("a"),
  b = makeLog("b", "readonly"),
  c = makeLog("c", "qualified");
const d = makeLog("d", "retired");
const list = {
  operators: [
    { name: "One", logs: [a, b] },
    { name: "Two", tiled_logs: [c, d] },
  ],
};
const stamp = (id) => ({ LogID: id, SCTStatus: "verified", SCTTime: from });
const assess = (browser, ids, days = 180) => embeddedPolicy(browser, cert(days), ids.map(stamp), list);
for (const browser of ["Chrome", "Apple"]) {
  assert.equal(assess(browser, ["a", "c"]).verdict, "Meets requirements");
  assert.equal(assess(browser, ["a", "a"]).verdict, "Falls short");
  assert.equal(assess(browser, ["a", "b"]).verdict, "Falls short");
  assert.equal(assess(browser, ["a", "c"], 181).verdict, "Falls short");
  assert.equal(assess(browser, ["a", "b", "c"], 181).verdict, "Meets requirements");
  assert.equal(assess(browser, ["d", "a"]).verdict, "Meets requirements");
  assert.equal(assess(browser, ["d"]).current, false);
  assert.equal(assess(browser, ["a", "missing"]).verdict, "Inconclusive");
  assert.equal(
    embeddedPolicy(browser, cert(90), [stamp("a"), { ...stamp("c"), SCTStatus: "unknown" }], list)
      .verdict,
    "Inconclusive",
  );
  assert.equal(
    embeddedPolicy(browser, cert(90), [stamp("a"), { ...stamp("c"), SCTStatus: "invalid" }], list)
      .verdict,
    "Falls short",
  );
}
assert.equal(assess("Apple", ["a", "b"]).credit, 1);
assert.equal(assess("Apple", ["a", "b", "c"], 399).verdict, "Inconclusive");
assert.equal(embeddedPolicy("Chrome", cert(180, 0), [stamp("a"), stamp("c")], list).required, 2);
assert.equal(embeddedPolicy("Apple", cert(180, 0), [stamp("a"), stamp("c")], list).required, 3);
const retired = [stamp("a"), { ...stamp("d"), SCTTime: from + 86400000 }];
assert.equal(embeddedPolicy("Chrome", cert(90), retired, list).verdict, "Meets requirements");
assert.equal(embeddedPolicy("Apple", cert(90), retired, list).verdict, "Falls short");
c.previous_operators = [{ name: "One", end_time: "2025-01-03T00:00:00Z" }];
assert.equal(assess("Chrome", ["a", "c"]).verdict, "Falls short");
delete c.previous_operators;
const old = {
  Names: ["Example.ORG", "old.example.org"],
  From: "2024-08-01",
  Until: "2025-01-12",
  PublicKeyHash: "old",
  Issuer: "Old CA",
  IssuanceHash: "old",
};
const current = ctx.issueFromCertificate(cert(90), "now");
const diff = issuanceChanges(current, old);
assert.equal(diff.key, "Key rotated");
assert.equal(diff.issuer, "Issuer changed");
assert.equal(diff.extended, true);
assert.equal(diff.removed[0], "old.example.org");
assert.equal(issuanceChanges(current, { ...old, PublicKeyHash: null }).key, "Key unknown");
const sample = {
  LogID: "a",
  Proof: { Index: 42, SCTVerified: true },
  Entry: { Leaf: "leaf", DER: "extra" },
};
const record = {
  CertificateDER: "public",
  Fingerprint: "cert",
  Certificates: [cert(90)],
  Calls: ["private"],
  Results: [sample, sample, { LogID: "b", Error: "unresolved" }],
};
const bundle = evidenceBundle(record);
assert.equal(bundle.Proofs.length, 1);
assert.doesNotMatch(JSON.stringify(bundle), /private|extra|unresolved/);
assert.equal(evidenceBundle({ Results: [] }), null);
async function run() {
  ctx.ctIndex = {
    async *batches() {
      yield [
        old,
        { ...old, Fingerprint: "different" },
        { ...old, Names: ["other"], IssuanceHash: "other" },
      ];
    },
  };
  const result = await issueHistory(current, "example.org", ctx.ctIndex, new AbortController().signal);
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0], current);
  const same = { ...current, Fingerprint: "second", IssuanceHash: "second" };
  const tied = ctx.historyMarkup({ rows: [current, same] }, "now");
  assert.match(tied, /Same validity start/);
  assert.doesNotMatch(tied, /Possible renewal/);
  assert.match(tied, /data-state="selected"/);
  const savedDate = ctx.date;
  ctx.date = (x) => x.slice(0, 10);
  const later = { ...same, From: new Date(from + 3000).toISOString() };
  const distinct = ctx.historyMarkup({ rows: [later, current] }, "now");
  assert.match(distinct, /00:00:03 UTC[\s\S]*00:00:00 UTC/);
  assert.doesNotMatch(distinct, /Same validity start/);
  ctx.date = savedDate;
  const proofs = ctx.proofTimeline([
    { Log: "Later", Timestamp: from + 1000, Index: 3 },
    { Log: "Earlier", Timestamp: from, Index: 5 },
  ]);
  assert.ok(proofs.indexOf("Earlier") < proofs.indexOf("Later"));
  const review = ctx.lookupReview();
  const calls = [];
  ctx.ctFetch = async (path) => {
    calls.push(path);
    return Response.json({ ...list, version: 5, assetVersionV2: 7 });
  };
  review.reset();
  review.show({ ...record, Results: [{ ...sample, ...stamp("a") }, stamp("c")] }, false, "example.org");
  assert.equal($("certificateTabs").hidden, false);
  assert.equal($("certDetails").hidden, false);
  assert.equal($("proofExport").hidden, true);
  $("proofExportTab").onclick();
  assert.equal($("proofExport").hidden, false);
  assert.match($("proofScope").innerHTML, /1 verified inclusion/);
  assert.match($("proofTimeline").innerHTML, /Signed tree snapshots/);
  assert.equal($("certDetails").hidden, true);
  assert.equal(calls.length, 0);
  await $("browserPolicyTab").onclick();
  assert.equal($("proofExport").hidden, true);
  assert.equal($("browserPolicyTab")["aria-pressed"], "true");
  $("certDetailsTab").onclick();
  await $("browserPolicyTab").onclick();
  assert.deepEqual(calls, ["/ct-api/list", "/ct-api/apple-list"]);
  assert.match(
    $("policyRows").innerHTML,
    /Chrome[\s\S]*Meets requirements[\s\S]*Apple[\s\S]*Meets requirements/,
  );
  ctx.ctSnapshot = { ...list, log_list_timestamp: "2026-01-01" };
  ctx.ctFetch = async () => {
    throw Error("unavailable");
  };
  review.reset();
  review.show({ ...record, Results: [{ ...sample, ...stamp("a") }, stamp("c")] }, false, "example.org");
  await $("browserPolicyTab").onclick();
  assert.equal($("policyRows").innerHTML.match(/Inconclusive/g).length, 2);
  assert.equal($("retryPolicy").hidden, false);
  ctx.ctFetch = async () => Response.json(list);
  await $("retryPolicy").onclick();
  assert.equal($("retryPolicy").hidden, true);
  await $("issueHistoryTab").onclick();
  assert.match($("historyRows").innerHTML, /Possible renewal.*Key rotated/);
  review.reset();
  assert.equal($("browserPolicy").hidden, true);
  assert.equal($("saveProofs").onclick, null);
  review.show({ Results: [sample] }, true, "");
  assert.equal($("certificateTabs").hidden, true);
  assert.equal($("proofExport").hidden, false);
  assert.equal($("certDetails").hidden, true);
  assert.equal($("inspectCertificate").hidden, false);
  assert.match($("proofScope").innerHTML, /No certificate is bound/);
  review.reset();
  assert.equal($("certDetails").hidden, false);
  ctx.ctFetch = async (path, opts) => {
    assert.equal(path, "/ct-api/evidence");
    assert.equal(opts.method, "POST");
    assert.equal(JSON.parse(opts.body).Format, "ct-explorer/v1");
    return Response.json({ Verified: [{ Log: "Maple", Index: 42, Size: 66, Root: "abc" }] });
  };
  const replay = (text) =>
    $("evidenceFile").onchange({ target: { files: [{ text: async () => text, size: text.length }] } });
  await replay(JSON.stringify(bundle));
  assert.match($("evidenceResult").innerHTML, /Maple[\s\S]*42[\s\S]*66/);
  await replay('{"Format":"ct-explorer/v1","data":"-----BEGIN PRIVATE KEY-----"}');
  assert.match($("evidenceResult").textContent, /public CT Explorer evidence/);
  console.log("CT issuance history, policy and evidence export passed");
}
run();
