// DOM stand-ins exercise the event handlers without a browser or network.
const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const markup = fs.readFileSync("web/index.html", "utf8");
const sidebar = markup.match(/<nav id="sidebar"[\s\S]*?<\/nav>/)[0];
for (const section of ["ctLogs", "issuers", "activity", "analytics"]) {
  assert.ok(sidebar.includes('id="' + section + '"'));
  assert.equal(markup.split('id="' + section + '"').length, 2);
  assert.ok(markup.includes('<option value="' + section + '"'));
}
const toolbar = markup.match(/<header>[\s\S]*?<\/header>/)[0];
for (const name of ["query", "openLocate"]) {
  assert.ok(toolbar.includes('id="' + name + '"'));
  assert.equal(markup.split('id="' + name + '"').length, 2);
}
assert.match(markup, /data-mode="website" aria-pressed="true"/);
assert.ok(toolbar.indexOf('class="toolLens logTools"') < toolbar.indexOf('id="openLocate"'));
assert.ok(toolbar.indexOf('id="openLocate"') < toolbar.indexOf('id="query"'));
assert.ok(toolbar.indexOf('id="query"') < toolbar.indexOf('id="helpButton"'));
assert.ok(toolbar.includes("<span>Locate</span>"));
assert.ok(toolbar.includes("Locate by website, certificate or leaf hash"));
assert.match(toolbar, /Search<small>Indexed only/);
assert.match(markup, /id="searchScope">Certificate results cover indexed entries only/);
const elements = { certificateDrawer: { hidden: true } };
const document = {
  addEventListener(k, cb) {
    this[k] = cb;
  },
  getElementById(id) {
    return (elements[id] ??= {
      value: "",
      children: [],
      click() {
        return this.onclick();
      },
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
      showPopover() {
        this.onbeforetoggle?.({ newState: "open" });
      },
      hidePopover() {
        this.onbeforetoggle?.({ newState: "closed" });
      },
      focus() {},
      scrollIntoView() {},
      style: {
        setProperty(k, v) {
          this[k] = v;
        },
        removeProperty(k) {
          delete this[k];
        },
      },
      getBoundingClientRect() {
        return { width: 220, left: 1050, right: 1270, bottom: 40 };
      },
      querySelector() {
        return null;
      },
      replaceChildren(...items) { this.children = items; },
      add() {},
      querySelectorAll() {
        return [];
      },
      addEventListener(k, cb) {
        this[k] = cb;
      },
      removeAttribute(key) {
        delete this[key];
      },
      setRangeText(text, from, to) {
        this.value = this.value.slice(0, from) + text + this.value.slice(to);
        this.selectionStart = from + text.length;
      },
      setAttribute(key, value) {
        this[key] = value;
      },
    });
  },
};
const ctx = vm.createContext({
  document,
  URL,
  Response,
  performance, setInterval, clearInterval,
  innerWidth: 1330,
  innerHeight: 880,
  matchMedia: () => ({ matches: false }),
  Option: class {},
  location: { protocol: "http:", hash: "" },
  AbortSignal,
  AbortController,
  setTimeout,
  clearTimeout,
  crypto: require("node:crypto").webcrypto,
  atob,
  btoa,
  TextEncoder, TextDecoder, ReadableStream,
  assert,
});
for (const f of [
  "ct-data",
  "ct-reader",
  "ct-tree",
  "ct-match",
  "ct-navigation",
  "ct",
  "ct-measures",
  "ct-analytics",
  "ct-issuers",
  "ct-finder",
  "ct-search",
  "ct-export",
  "ct-review",
  "ct-locate",
])
  vm.runInContext(fs.readFileSync("web/" + f + ".js", "utf8"), ctx);
// Exercise detection with overlapping Chromium, Safari and mobile UA tokens.
for (const [userAgent, maxTouchPoints, expected] of [
  ["Macintosh Chrome/150 Safari/537", 0, "chrome"],
  ["Windows Chrome/150 Safari/537 Edg/150", 0, "edge"],
  ["Macintosh Firefox/150", 0, "firefox"],
  ["Macintosh Version/26 Safari/605", 0, "safari"],
  ["Macintosh Version/26 Safari/605", 5, "mobile"],
  ["Android Chrome/150 Mobile Safari/537", 3, "mobile"],
  ["", 0, "other"],
]) {
  ctx.navigator = { userAgent, maxTouchPoints };
  vm.runInContext(fs.readFileSync("web/ct-locate.js", "utf8"), ctx);
  assert.equal(elements.exportBrowser.value, expected);
}
vm.runInContext("(" + run.toString() + ")()", ctx).then(() =>
  hostedDateSearch(),
);
async function run() {
  assert.equal($("state").value, "usable");
  assert.equal($("analyticsPanel").hidden, true);
  assert.equal($("sectionChoice").value, "ctLogs");
  assert.equal($("logModes").hidden, false);
  assert.equal($("activityModes").hidden, true);
  assert.equal($("issuerModes").hidden, true);
  assert.equal($("analysisSources").hidden, true);
  assert.equal($("count").textContent, "60 logs");
  assert.equal(selectedLog.state, "usable");
  assert.equal($("rows")["data-single-state"], "true");
  assert.equal($("stateControl")["data-filtered"], "true");
  const flags = new Set();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 360));
  const startupEnd = selectedLog.kind === "Static CT" ? 512 : 600;
  fetch = async (url) => {
    if (url.includes("/head/")) return {
      ok: true, text: async () => selectedLog.kind === "Static CT" ? "log\n600\nroot" : '{"tree_size":600}',
    };
    assert.ok(url.endsWith("index=" + (startupEnd - 32) + "&count=32"));
    return {
      ok: true,
      json: async () => Array.from({ length: 32 }, (_, i) => ({
        Index: startupEnd - 32 + i, Kind: "Certificate", Names: ["startup.test"],
      })),
    };
  };
  await settle();
  assert.match($("numbers").innerHTML, /<strong>startup.test<\/strong>/);
  assert.match($("numbers").innerHTML, /class="entryLine"/);
  assert.equal($("index").value, String(startupEnd - 1));
  assert.ok($("numbers").innerHTML.startsWith('<button data-index="' + (startupEnd - 1) + '"'));
  assert.equal($("later").disabled, true);
  $("explorer").classList = {
    contains(v) {
      return flags.has(v);
    },
    toggle(v) {
      if (flags.delete(v)) return false;
      flags.add(v);
      return true;
    },
  };
  for (const id of ["sideToggle", "infoToggle"]) {
    $(id).onclick();
    assert.equal(flags.size, 1);
    $(id).onclick();
    assert.equal(flags.size, 0);
  }
  $("query").click();
  await settle();
  assert.match($("coverage").textContent, /60 logs · Usable only/);
  assert.equal($("scanLogs").value, "usable");
  $("closeFind").click();
  $("state").value = "";
  render();
  assert.equal($("count").textContent, "166 logs");
  assert.equal($("stateControl")["data-filtered"], "false");
  const testRows = logs.slice(0, 2).map((l) => ({
    dataset: { name: l.raw.name },
    focus() {},
    scrollIntoView() {},
    setAttribute() {},
  }));
  $("rows").querySelectorAll = () => testRows;
  $("rows").keydown({
    key: "ArrowDown",
    target: testRows[0],
    preventDefault() {},
  });
  assert.equal(chosen, logs[1].raw.name);
  $("rows").querySelectorAll = () => [];

  assert.match($("detail").innerHTML, /3,501,950,757/);
  assert.doesNotMatch($("rows").innerHTML, /NaN|undefined/);
  let routine = 0,
    early = 0;
  for (const l of logs) {
    select(l);
    const html = $("detail").innerHTML;
    assert.equal(
      html.includes("Why was this log rejected?"),
      l.state === "rejected",
    );
    if (html.includes("fits routine")) routine++;
    if (html.includes("ahead of its scheduled")) early++;
  }
  assert.equal(routine, 14);
  assert.equal(early, 4);
  assert.match(rejectionContext({ state: "rejected" }), /too few dates/);
  $("events").onclick();
  $("activity").click();
  $("ctLogs").click();
  assert.equal($("events")["aria-pressed"], true);
  assert.equal($("activityModes").hidden, true);
  $("query").value = "state:read-only xenon operator:google api:rfc6962";
  render();
  assert.equal($("count").textContent, "2 logs");
  assert.ok(
    matchesLog(
      logs[0],
      searchTerms(logs[0].raw.monitoring_url || logs[0].raw.url),
    ),
  );
  const cert = {
    Index: 120,
    Curve: "P-256",
    SigningCurve: "P-384",
    Algorithm: "ECDSA-SHA256",
    Kind: "Precertificate",
    Issuer: "CN=Let's Encrypt",
    Serial: "ab12",
    LeafHash: "abcdef12",
    Fingerprint: "1234abcd",
    Names: ["foo.test", "bar.test"],
    Timestamp: "2026-02-01T00:00:00Z",
  };
  for (const q of [
    'issuer:"Let\'s Encrypt" dns:bar.test',
    "type:precert #120",
    "curve:p-256 signingcurve:P-384 algorithm:ecdsa",
    "serial:00:AB:12",
    "Serial Number: 00 AB 12",
    "serial=00AB12",
    "00 AB 12",
    "0xAB12",
    "serial:dec:43794",
    "serial:00-ab-12 type:precert",
    "leaf:ab:cd:ef",
    "12:34:AB:CD",
    "logged:2026-02",
    "bar.test encrypt",
  ])
    assert.ok(matchesEntry(cert, searchTerms(q)), q);
  for (const q of [
    "curve:P-384",
    "signingcurve:P-256",
    "type:cert",
    "#12",
    "index:12",
    "issuer:bar.test",
    "serial:ab",
    "dns:bar.test logged:2025",
  ])
    assert.ok(!matchesEntry(cert, searchTerms(q)), q);
  $("query").value = "xenon";
  render();
  assert.equal($("count").textContent, "3 logs");
  $("state").value = "readonly";
  render();
  assert.equal($("count").textContent, "2 logs");
  $("kind").value = "Static CT";
  render();
  assert.equal($("count").textContent, "0 logs");
  $("reset").onclick();
  assert.equal($("state").value, "usable");
  $("state").value = "";
  render();
  fetch = async () => ({ ok: true, json: async () => ctSnapshot });
  await $("refresh").onclick();
  assert.ok(refreshed);
  for (const l of [logs[1], logs[13]]) {
    select(l);
    const root = logs[1].info.final_tree_head.sha256_root_hash;
    fetch = async () => ({
      ok: true,
      text: async () =>
        l.raw.monitoring_url
          ? ["test", "123", root].join(String.fromCharCode(10))
          : JSON.stringify(logs[1].info.final_tree_head),
    });
    await $("head").onclick();
    assert.match(
      $("result").innerHTML,
      l.raw.monitoring_url ? /123 entries/ : /match the directory/,
    );
  }
  $("index").value = "0";
  $("head").disabled = false;
  select(logs[1]);
  fetch = async () => ({
    ok: true,
    json: async () => [
      { Index: 0, Kind: "Certificate" },
      {
        Index: 1,
        Kind: "Precertificate",
        Serial: "1",
        Subject: "<test>",
        PublicKeyAlgorithm: "ECDSA",
        Curve: "P-256",
        Algorithm: "ECDSA-SHA256",
        Issuer: "CN=Test CA,O=Test Org",
        Leaf: "QUJDREVGRw==",
        DER: "YWJjZA==",
        From: "2026-01-01T00:00:00Z",
        Until: "2026-02-01T00:00:00Z",
        Timestamp: "2026-01-02T00:00:00Z",
        Names: ["example.test"],
      },
    ],
  });
  await $("numbers").go(1);
  assert.match($("entry").innerHTML, /Precertificate #1/);
  assert.match($("entry").innerHTML, /Test CA/);
  assert.doesNotMatch(
    $("entry").innerHTML,
    /O=Test Org|QUJDREVGRw==|Serial number/,
  );
  assert.equal($("entryTools").open, false);
  assert.match(
    $("detail").innerHTML,
    /<details id="entryTools"><summary>Import and request details/,
  );
  const tab = (key) =>
    $("entry").onclick({
      target: { closest: () => ({ dataset: { tab: key } }) },
    });
  tab("Tree");
  assert.match($("entry").innerHTML, /Merkle tree/);
  assert.match($("entry").innerHTML, /Leaf #1/);
  assert.deepEqual(merkleSteps(6, 7), [
    { start: 4, split: 6, end: 7 },
    { start: 0, split: 4, end: 7 },
  ]);
  assert.deepEqual(merkleSteps(0, 1), []);
  assert.equal(merkleSteps(0, 2 ** 40).length, 40);
  const preview = merkleView({ Index: 1 }, new Map([[6, {}]]), null, "", true);
  assert.match(preview.html, /Prefix preview/);
  assert.doesNotMatch(
    preview.html,
    /How to read|Squares represent|Siblings run/,
  );
  const slider = { value: 3, setAttribute() {} },
    leaf = {},
    root = {},
    digest = {},
    info = { querySelector: () => digest },
    marks = [];
  const canvas = {
    querySelectorAll() {
      marks.splice(0);
      marks.push(
        ...Array.from(this.innerHTML.matchAll(/data-node=/g), () => ({
          setAttribute() {},
        })),
      );
      return marks;
    },
  };
  const mount = (view) =>
    view.mount({
      querySelector: (key) =>
        ({ input: slider, ".treeCanvas": canvas, ".treeNode": info })[key],
      querySelectorAll: () => [leaf, root],
    });
  mount(preview);
  assert.equal(marks.length, 13);
  assert.match(info.innerHTML, /Selected leaf #1/);
  marks[0].onclick();
  assert.match(info.innerHTML, /Preview root 0–6/);
  mount(
    merkleView(
      { Index: 1 },
      new Map(),
      { tree_size: 3501950757 },
      "Final head",
      false,
    ),
  );
  assert.equal(marks.length, 15);
  assert.equal(leaf.disabled, true);
  root.onclick();
  assert.match(info.innerHTML, /Root 0–3,501,950,756/);
  assert.equal(root.disabled, true);
  leaf.onclick();
  assert.match(info.innerHTML, /Selected leaf #1/);
  const hashes = new Map(
    [0, 1, 2].map((i) => [
      i,
      { record: { LeafHash: "0" + String(i) + "00".repeat(31) } },
    ]),
  );
  assert.equal(
    await localMerkleHash(0, 3, hashes),
    "e82e60563e73c2b66463745595aa986cd9a5a7e46e52cf2c832144c791f12e7b",
  );
  const base64Hash = hex => btoa(String.fromCharCode(...hex.match(/../g).map(pair => parseInt(pair, 16))));
  const replay = {
    Index: 1, Size: 3,
    Leaf: base64Hash(hashes.get(1).record.LeafHash),
    Path: [0, 2].map(i => base64Hash(hashes.get(i).record.LeafHash)),
    Root: base64Hash(await localMerkleHash(0, 3, hashes)),
  };
  const merges = await proofMerges(replay, merkleSteps(1, 3));
  assert.equal(merges[0].siblingLeft, true);
  assert.equal(merges[1].siblingLeft, false);
  assert.equal(merges[1].parent, await localMerkleHash(0, 3, hashes));
  assert.match(proofChecks(replay), /2 sibling hashes/);
  assert.doesNotMatch(proofChecks(replay), /Signed timestamp verified/);
  assert.match(proofChecks({ ...replay, SCTVerified: true }), /Signed timestamp verified/);
  assert.match(proofChecks({ Index: 0, Size: 1, Path: [] }), /one entry/);
  assert.match(proofProblem("Log returned HTTP 429"), /rate limiting/);
  hashes.delete(1);
  assert.equal(await localMerkleHash(0, 3, hashes), null);
  assert.equal(await localMerkleHash(0, 2, hashes), null);
  tab("Details");
  assert.match($("entry").innerHTML, /Subject key curve.*P-256/);
  assert.match($("entry").innerHTML, /Signing key curve.*Unknown/);
  assert.match($("entry").innerHTML, /&lt;test&gt;/);
  tab("Raw");
  assert.match($("entry").innerHTML, /Leaf hash/);
  assert.match(
    $("entry").innerHTML,
    /id="entryGuide" popover.*Leaf hash and fingerprint/,
  );
  assert.match(
    $("entry").innerHTML,
    /<details><summary>Leaf · Base64<\/summary><pre>QUJDREVGRw==/,
  );
  assert.doesNotMatch($("entry").innerHTML, /<details open/);
  fetch = async () => {
    throw Error("Network error");
  };
  await $("prev").onclick();
  assert.equal($("entryTools").open, true);
  assert.equal($("loadPage")["aria-busy"], "false");
  $("index").value = "1";
  $("index").oninput();
  await $("read").onclick();
  assert.equal($("entryTools").open, false);
  assert.match($("path").innerHTML, /2026 H2/);
  assert.match($("path").innerHTML, /Argon/);
  $("index").value = "-1";
  $("index").oninput();
  assert.ok($("read").disabled);
  $("explorer").classList.contains = () => false;
  select(logs[2]);
  select(logs[1]);
  $("windows").click();
  assert.ok(($("rows").innerHTML.match(/<h3>/g) || []).length > 1);
  assert.ok(!$("indices").hidden);
  assert.equal($("numbers").innerHTML, "");
  let reads = 0;
  fetch = async (url) => {
    reads++;
    const start = 3501950757 - 32 * reads;
    assert.ok(url.endsWith("index=" + start + "&count=32"));
    return {
      ok: true,
      json: async () =>
        Array.from({ length: 32 }, (_, i) => start + i).map((Index) => ({
          Index,
          Kind: "Certificate",
          Serial: "a",
          Names: ["example.test", "alias.test"],
          Timestamp: "2026-01-02T00:00:00Z",
        })),
    };
  };

  await settle();
  assert.equal(reads, 1);
  assert.match($("numbers").innerHTML, /example.test/);
  assert.match($("entry").innerHTML, /Certificate #3501950756/);
  tab("Tree");
  assert.match($("entry").innerHTML, /Final head/);
  await $("next").onclick();
  assert.match($("entry").innerHTML, /Merkle tree/);
  assert.match($("entry").innerHTML, /Certificate #3501950755/);
  tab("Overview");
  assert.equal(reads, 1);
  assert.equal($("position").max, "3501950756");
  assert.equal($("pageCount").textContent, "32");
  assert.equal($("pageCount").title, "32 loaded on this page");
  $("entryFilter").value = "dns:alias.test #3501950755";
  $("entryFilter").oninput();
  assert.match($("numbers").innerHTML, /alias.test/);
  assert.equal($("pageCount").textContent, "1 of 32");
  assert.equal($("indexNote").textContent, "");
  assert.equal(reads, 1);
  $("entryFilter").value = "no such entry";
  $("entryFilter").oninput();
  assert.match($("numbers").innerHTML, /No matches/);
  await $("earlier").click();
  assert.equal(reads, 2);
  assert.match($("entry").innerHTML, /Certificate #3501950724/);
  assert.match($("numbers").innerHTML, /#3,501,950,724</);
  $("index").value = "3501950757";
  $("index").oninput();
  assert.match($("indexNote").textContent, /outside/);
  $("index").value = "1";
  $("index").oninput();
  assert.equal($("index").value, "1");
  const requests = [];
  fetch = async (url, options) => {
    const first = Number(url.match(/index=(\d+)/)[1]);
    requests.push(first);
    const count = Number(url.match(/count=(\d+)/)?.[1] || 1);
    return {
      ok: true,
      json: async () =>
        Array.from({ length: count }, (_, i) => ({
          Index: first + i,
          Kind: "Certificate",
          Serial: "a",
        })),
    };
  };
  // This final log has five entries on its oldest page.
  await $("numbers").go(0);
  assert.equal($("numbers").pageEnd, 5);
  assert.equal($("earlier").disabled, true);
  assert.match($("numbers").innerHTML, /data-index="4".*data-index="0"/);
  await $("later").click();
  assert.equal($("index").value, "36");
  assert.equal($("numbers").pageStart, 5);
  await $("earlier").click();
  assert.equal($("index").value, "4");
  assert.deepEqual(requests, [0, 5, 0]);
  requests.length = 0;
  for (const n of ["6", "65", "650"]) {
    $("index").value = n;
    $("index").oninput();
  }
  await settle();
  assert.deepEqual(requests, [645]);
  assert.match($("entry").innerHTML, /Certificate #650/);
  $("position").value = "700";
  $("position").oninput();
  $("position").value = "750";
  $("position").oninput();
  await settle();
  assert.deepEqual(requests, [645, 741]);
  assert.equal($("index").value, "750");
  $("index").value = "901";
  $("index").oninput();
  await settle();
  assert.equal($("index").value, "901");
  assert.match($("entry").innerHTML, /Certificate #901/);
  const normal = fetch;
  let finish, signal;
  fetch = (url, options) =>
    new Promise((resolve) => {
      signal = options.signal;
      finish = () => resolve(normal(url, options));
    });
  const delayed = $("numbers").go(1000);
  fetch = normal;
  await $("numbers").go(1200);
  assert.equal(signal.aborted, true);
  finish();
  await delayed;
  assert.match($("entry").innerHTML, /Certificate #1200/);
  assert.equal($("index").value, "1200");
  await $("loadPage").onclick();
  assert.equal(requests.at(-1), 1189);
  $("index").value = "1300";
  $("index").oninput();
  const before = requests.length;
  $("look").click();
  assert.equal(quick.open, true);
  assert.match($("quickContent").innerHTML, /Argon2026h2/);
  $("dismissQuick").click();
  assert.equal(quick.open, false);
  showMenu(1300, 870);
  assert.match($("visit").href, /get-sth$/);
  $("leftGrip").onkeydown({ key: "ArrowRight", preventDefault() {} });
  assert.equal($("explorer").style["--preferred-left"], "232px");
  $("leftGrip").ondblclick();
  assert.equal($("explorer").style["--preferred-left"], undefined);
  $("windows").click();
  await settle();
  assert.equal(requests.length, before + 1);
  assert.equal($("index").value, "1300");
  for (const mode of ["activity", "events", "windows"]) {
    $(mode).click();
    assert.ok(!$("indices").hidden);
    assert.match($("entry").innerHTML, /Certificate #1300/);
    assert.match($("numbers").innerHTML, /#1,300/);
    assert.equal($("index").value, "1300");
  }
  await settle();
  assert.equal(requests.length, before + 1);
  const paths = [];
  fetch = async (url) => {
    paths.push(url);
    if (url.includes("count="))
      return {
        ok: false,
        status: 502,
        text: async () => "Log returned HTTP 400",
      };
    return {
      ok: true,
      json: async () => ({ Index: 5001, Kind: "Certificate" }),
    };
  };
  await $("numbers").go(5001);
  assert.equal(paths.length, 2);
  assert.match(paths[1], /index=5001$/);
  assert.match($("entry").innerHTML, /Certificate #5001/);
  fetch = async () => ({ ok: false });
  await $("refresh").onclick();
  assert.match($("notice").textContent, /Refresh failed/);
  await ctIndex.clear();
  await $("analytics").click();
  assert.equal($("observed")["aria-pressed"], "true");
  assert.match($("analyticsPanel").innerHTML, /Reported entries/);
  const population = ctPopulation([
    { log: { ...selectedLog, kind: "Static CT" }, size: 300 },
    {
      log: { ...logs.find((l) => l !== selectedLog), kind: "RFC 6962" },
      size: 744,
    },
  ]);
  assert.equal(population.total, 1000);
  assert.equal(ctDraw(population, () => 0.255).index, 255);
  assert.equal(ctDraw(population, () => 0.256).index, 0);
  assert.equal(ctDraw(population, () => 0.999).index, 743);
  const limits = ctInterval(50, 100);
  assert.ok(
    limits[0] > 0.4 && limits[0] < 0.41 && limits[1] > 0.59 && limits[1] < 0.6,
  );
  const measuredLog = logs.find(
    (l) => l.state === "usable" && l.kind === "RFC 6962",
  );
  const end = Date.now();
  const runAt = (hoursAgo, size) => {
    const at = end - hoursAgo * 3600000;
    return { id: String(at), heads: { [measuredLog.raw.log_id]: { at, size } } };
  };
  ctMeasures.setHeadHistory([runAt(4, 1), runAt(3, 5), runAt(1, 10), runAt(0, 10)]);
  const series = ctMeasures.activitySeries(measuredLog.raw.log_id, end);
  assert.equal(series.measured, 2);
  assert.equal(series.health, "Quiet");
  assert.equal(series.added, 4);
  assert.equal(series.bars[22], null);
  assert.equal(series.bars[23].count, 0);
  assert.equal(series.latest.size, 10);
  const activityCell = {};
  const activityRow = {
    dataset: { log: measuredLog.raw.log_id },
    firstElementChild: { textContent: measuredLog.raw.description },
    querySelector: () => activityCell,
    querySelectorAll: () => [],
    setAttribute(key, value) { this[key] = value; },
  };
  $("rows").querySelectorAll = (selector) =>
    selector === ".row[data-log]" ? [activityRow] : [];
  $("activity").click();
  assert.equal($("activityModes").hidden, false);
  assert.equal($("logModes").hidden, true);
  assert.equal($("range24")["aria-pressed"], "true");
  assert.match($("rows").innerHTML, /Added/);
  assert.match(activityCell.innerHTML, /[+]4 ·/);
  assert.match(activityRow["aria-label"], /2 of 24 hours observed/);
  ctMeasures.setHeadHistory(Array.from({ length: 25 }, (_, i) => runAt(24 - i, i)));
  assert.match(activityRow["aria-label"], /24 of 24 hours observed/);
  assert.match(activityCell.innerHTML, /Growing/);
  ctMeasures.openActivity(activityRow, "23");
  assert.match($("activityChecks").innerHTML, /checkedInterval/);
  assert.equal($("activityDetails").open, true);
  $("closeActivity").click();
  const day = 86400000;
  const today = Math.floor(end / day) * day;
  const daily = Array.from({ length: 32 }, (_, i) => [today - (32 - i) * day + 1000, i]);
  ctMeasures.setHeadHistory([runAt(0, 32)], { [measuredLog.raw.log_id]: daily }, [measuredLog.raw.log_id]);
  assert.match(activityCell.innerHTML, /Check failed/);
  const originalAxis = $("rows").querySelector;
  $("rows").querySelector = () => ({});
  const changePeriod = value => {
    $("range" + value).click();
    assert.equal($("range" + value)["aria-pressed"], "true");
  };
  changePeriod("7");
  assert.match(activityRow["aria-label"], /7 of 7 days observed/);
  changePeriod("30");
  assert.match(activityRow["aria-label"], /30 of 30 days observed/);
  changePeriod("365");
  assert.match(activityRow["aria-label"], /31 of 365 days observed/);
  changePeriod("24");
  $("rows").querySelector = originalAxis;
  $("rows").querySelectorAll = () => [];
  await $("analytics").click();
  ctMeasures.setHeadHistory([]);
  ctMeasures.ingest({
    [measuredLog.raw.log_id]: { at: 100000, size: 1234000 },
  });
  ctMeasures.ingest({
    [measuredLog.raw.log_id]: { at: 200000, size: 1234567 },
  });
  assert.match($("analyticsPanel").innerHTML, /1,234,567/);
  assert.match($("analyticsPanel").innerHTML, /\+567/);
  await $("estimated").click();
  assert.match($("analyticsPanel").innerHTML, /Random sample/);
  const doMeasure = (measure) =>
    $("analyticsPanel").click({
      target: { closest: () => ({ dataset: { measure } }) },
    });
  let measurements = 0;
  const oldFetch = fetch;
  fetch = async (url) => {
    assert.match(url, /^\/ct-api\/entry\//);
    if (++measurements === 2)
      return {
        ok: false,
        status: 502,
        text: async () => "Log returned HTTP 429",
      };
    return {
      ok: true,
      json: async () => ({
        Index: +new URL(url, "http://localhost").searchParams.get("index"),
        Issuer: "Test <CA>",
        Kind: "Certificate",
        Serial: "12",
        Names: ["*.test"],
      }),
    };
  };
  await doMeasure("sample");
  assert.equal(measurements, 2);
  assert.match($("analyticsPanel").innerHTML, /Rate limited/);
  assert.match($("analyticsPanel").innerHTML, /Test &lt;CA&gt;/);
  assert.match($("analyticsPanel").innerHTML, /Wilson/);
  assert.match($("analyticsPanel").innerHTML, /intervalRow intervalHead/);
  assert.match($("analyticsPanel").innerHTML, /95% interval/);
  const pendingSample = doMeasure("sample");
  await $("indexed").click();
  await pendingSample;
  assert.ok(measurements <= 3);
  assert.match($("analyticsPanel").innerHTML, /No indexed entries/);
  const tiledForSize = logs.find(
    (l) => l.state === "usable" && l.kind === "Static CT",
  );
  ctMeasures.show("observed", [measuredLog, tiledForSize]);
  fetch = async (url) => {
    assert.match(url, /^\/ct-api\/head\//);
    return {
      ok: true,
      text: async () =>
        url.endsWith(tiledForSize.raw.name)
          ? "origin\n600\nroot\n"
          : '{"tree_size":1234568}',
    };
  };
  await doMeasure("refresh");
  assert.match($("analyticsPanel").innerHTML, /1,235,168/);
  assert.match($("analyticsPanel").innerHTML, /2 of 2 requests succeeded/);
  const observedPanel = $("analyticsPanel"),
    treeTable = $("treeTable");
  const originalQuery = observedPanel.querySelector;
  observedPanel.querySelector = (selector) =>
    selector === ".sizeTable" ? treeTable : null;
  const filterLogs = (value) =>
    observedPanel.input({ target: { id: "sizeFilter", value } });
  filterLogs("static ct");
  assert.ok(treeTable.innerHTML.includes(tiledForSize.raw.description));
  assert.ok(!treeTable.innerHTML.includes(measuredLog.raw.description));
  filterLogs("no such operator");
  assert.match(treeTable.innerHTML, /No matching logs/);
  filterLogs("");
  const rowOrder = () =>
    treeTable.innerHTML.indexOf(tiledForSize.raw.description) -
    treeTable.innerHTML.indexOf(measuredLog.raw.description);
  assert.ok(rowOrder() > 0);
  observedPanel.click({
    target: { closest: () => ({ dataset: { sort: "size" } }) },
  });
  assert.ok(rowOrder() < 0);
  observedPanel.click({
    target: { closest: () => ({ dataset: { sort: "change" } }) },
  });
  assert.ok(rowOrder() > 0);
  observedPanel.querySelector = originalQuery;
  fetch = oldFetch;
  await $("indexed").click();
  assert.match($("analyticsPanel").innerHTML, /No indexed entries/);
  $("windows").click();
  const other = logs.find(
    (l) =>
      l.raw.log_id !== selectedLog.raw.log_id &&
      l.info.final_tree_head?.tree_size > 500,
  );
  const sample = {
    Index: 123,
    Kind: "Certificate",
    Names: ["scope.test", "alternate.example"],
    Until: "2027-09-01T00:00:00Z",
    Issuer: "<Google>",
    Algorithm: "SHA256-RSA",
    Fingerprint: "abcdef12",
    DER: "private",
    Leaf: "raw",
  };
  await ctIndex.save(selectedLog, [sample, sample]);
  await ctIndex.save(other, [{ ...sample, Names: ["other.test"] }]);
  const same = await ctIndex.sightings(sample);
  assert.equal(same.length, 2);
  const sightingsPreview = await sightingSummary(selectedLog, sample);
  assert.equal(sightingsPreview.preview, "2 entries in 2 logs");
  const single = await sightingSummary(selectedLog, { ...sample, Fingerprint: "unique" });
  assert.equal(single.preview, "1 known log");
  const finalRecord = { ...sample, LeafHash: "ab".repeat(32), IssuanceHash: "signed-fields" };
  const related = { ...finalRecord, Index: 130, Kind: "Precertificate", Fingerprint: "prec", log: other.raw.log_id };
  const unrelated = { ...related, Index: 131, IssuanceHash: "different" };
  const matches = matchingSightings(finalRecord, selectedLog, null, [...same, related, unrelated, related]);
  assert.equal(matches.length, 3);
  assert.equal(matches.filter(m => m.selected).length, 1);
  assert.equal(matches.filter(m => !m.exact).length, 1);
  assert.ok(matches.every(m => !m.proof));
  const sightingList = $("sightingList");
  document.createElement = () => ({ isConnected: true });
  sightingList.replaceChildren = () => {};
  await openSightings(selectedLog, finalRecord, null);
  assert.equal($("sightingStatus").textContent, "2 entries across 2 logs");
  assert.match(sightingList.innerHTML, /Verify inclusion/);
  assert.match(sightingList.innerHTML, /aria-current="true"/);
  assert.match(sightingTime("2026-12-21T00:00:00.100Z", "2026-12-20T23:59:59.900Z"), /[+]200 ms/);
  assert.match(sightingTime(sample.Until, sample.Until), /Same time/);
  const verifiedRecord = { ...related, LeafHash: "leaf" };
  rememberSightings([{ LogID: other.raw.log_id, Entry: verifiedRecord, Proof: { Size: 200 } }]);
  $("certificateSightings").close();
  await openSightings(selectedLog, finalRecord, null);
  assert.match(sightingList.innerHTML, /Matching signed fields/);
  assert.match(sightingList.innerHTML, /View proof/);
  assert.equal($("proofCount").textContent, "1 of 3 inclusions verified");
  $("certificateSightings").close();
  verifiedSightings.clear();
  delete document.createElement;
  for await (const rows of ctIndex.batches(selectedLog.raw.log_id)) {
    assert.equal(rows.length, 1);
    assert.ok(!("DER" in rows[0]) && !("Leaf" in rows[0]));
  }
  const flatIssuers = new Map(), submitted = new Map();
  addIssuerRows(flatIssuers, ["rootA", "rootB"].map((Fingerprint, Index) => ({
    ...sample, Index, IssuerPath: [{ Fingerprint: "ca" }, { Fingerprint }],
  })), submitted);
  assert.equal(flatIssuers.get(sample.Issuer).leaves.size, 1);
  assert.deepEqual(resolveIssuerPaths(submitted).map(path => [path.chain[0].Fingerprint, path.count]),
    [["rootA", 1], ["rootB", 1]]);
  const rollupPaths = new Map();
  const chainRow = (id, log, ...path) => ({ ...sample, log, IssuanceHash: id,
    IssuerPath: path.map(Fingerprint => ({ Fingerprint })) });
  addIssuerRows(new Map(), [
    chainRow("one", "logA", "ica1", "parent", "root"),
    chainRow("one", "logB", "ica1", "parent", "root"),
    chainRow("one", "logC", "ica2", "parent", "root"),
    chainRow("two", "logB", "ica2", "parent", "root"),
    chainRow("three", "logA", "root"),
  ], rollupPaths);
  const pathsForTotals = resolveIssuerPaths(rollupPaths);
  const totals = indexedIssuerTree(pathsForTotals, () => true);
  const rootTotals = totals.parents.get("ct/root");
  assert.equal(rootTotals.total, 3);
  assert.equal(rootTotals.direct.length, 1);
  assert.equal(rootTotals.entries, 5);
  assert.equal(rootTotals.logs.get("logA"), 2);
  assert.equal(rootTotals.children.get("ct/root/parent").total, 2);
  const filteredTotals = indexedIssuerTree(pathsForTotals, () => false, leaf => leaf.id === "one");
  assert.equal(filteredTotals.parents.get("ct/root").total, 1);
  assert.equal(filteredTotals.parents.get("ct/root").entries, 3);
  const refs = [{ Fingerprint: "intermediate" }, { Fingerprint: "root" }];
  await ctIndex.save(selectedLog, [{ ...sample, Timestamp: "2026-05-02T23:00:01Z", IssuerPath: refs }]);
  await ctIndex.save(other, [{ ...sample, Names: ["other.test"], Timestamp: "2026-05-03T04:00:04Z", IssuerPath: [
    { ...refs[0], Name: "<Google>", PublicKey: "ECDSA · P-256" }, { ...refs[1], Name: "Test root", Root: true, PublicKey: "RSA · 4096 bits" },
  ] }]);
  $("sectionChoice").value = "issuers";
  await $("sectionChoice").onchange();
  assert.equal($("issuerModes").hidden, false);
  assert.equal($("analysisSources").hidden, true);
  assert.equal($("issuerPanel").hidden, false);
  assert.match($("issuerOutline").innerHTML, /Test root[\s\S]*Root[\s\S]*&lt;Google&gt;[\s\S]*Intermediate/);
  assert.match($("issuerOutline").innerHTML, /Test root[\s\S]*>RSA 4096<[^]*&lt;Google&gt;[^]*>ECDSA P-256</);
  assert.match($("issuerOutline").innerHTML, /Root<span class="issuerTotal" aria-label="1 issuance">1<[^]*Intermediate<span class="issuerTotal" aria-label="1 issuance">1</);
  assert.match($("issuerInfo").innerHTML, /Issuances<\/dt><dd>1<[^]*Entries<\/dt><dd>2</);
  assert.match($("issuerInfo").innerHTML, /RSA · 4096 bits/);
  assert.match($("issuerInfo").innerHTML, /Submitted chain/);
  assert.match($("issuerRange").textContent, /2 May 2026.*23:00:01.*3 May 2026.*04:00:04 UTC/);
  assert.match($("issuerPeriod").textContent, /Local index · All logged dates/);
  const chooseDay = day => $("issuerDays").onclick({target:{dataset:{day}}});
  $("issuerCalendar").showPopover();
  chooseDay("2026-05-02");
  await $("issuerApply").click();
  assert.match($("issuerStatus").textContent, /1 indexed entry/);
  assert.doesNotMatch($("issuerRange").textContent, /3 May/);
  $("issuerCalendar").showPopover();
  chooseDay("2026-05-02");
  chooseDay("2026-05-03");
  await $("issuerApply").click();
  assert.match($("issuerStatus").textContent, /2 indexed entries/);
  $("issuerCalendar").showPopover();
  $("issuerLocal").click();
  await $("issuerApply").click();
  $("issuerCollapse").click();
  assert.equal($("issuerCollapse").disabled, true);
  assert.doesNotMatch($("issuerOutline").innerHTML, /Intermediate/);
  assert.match($("issuerOutline").innerHTML, /Root<span class="issuerTotal" aria-label="1 issuance">1</);
  $("issuerExpand").click();
  assert.match($("issuerOutline").innerHTML, /Intermediate[\s\S]*scope.test/);
  assert.equal($("issuerExpand").disabled, true);
  $("issuerCertificates").click();
  assert.match($("issuerOutline").innerHTML, /Newest validity start first/);
  assert.match($("issuerOutline").innerHTML, /scope.test/);
  assert.match($("issuerInfo").innerHTML, /2 indexed positions/);
  assert.equal($("issuerExpansion").hidden, true);
  assert.equal($("issuerWebsiteForm").hidden, true);
  $("issuerHierarchy").click();
  assert.equal($("issuerWebsiteForm").hidden, false);
  assert.equal($("analyticsPanel").hidden, true);
  assert.match($("issuerOutline").innerHTML, /&lt;Google&gt;/);
  assert.match($("issuerOutline").innerHTML, /1 issuance/);
  assert.match($("issuerStatus").textContent, /2 indexed entries/);
  $("issuerFilter").value = "ecdsa p-256";
  $("issuerFilter").oninput();
  assert.match($("issuerOutline").innerHTML, /&lt;Google&gt;/);
  $("issuerFilter").value = "alternate.example";
  $("issuerFilter").oninput();
  assert.match($("issuerOutline").innerHTML, /scope.test/);
  const leafAction = $("issuerOutline").innerHTML.split('title="scope.test"')[0].split('data-issuer-action="').at(-1).split('"')[0];
  $("issuerPanel").onclick({target:{closest: () => ({dataset:{issuerAction: leafAction}})}});
  assert.match($("issuerInfo").innerHTML, /2 indexed positions/);
  assert.doesNotMatch($("issuerInfo").innerHTML, /private/);
  $("issuerFilter").value = "";
  $("issuerFilter").oninput();
  await ctIndex.save(selectedLog, [sample]);
  await ctIndex.save(other, [{ ...sample, Names: ["other.test"] }]);
  const panel = $("analyticsPanel");
  await $("analytics").click();
  assert.equal($("issuerPanel").hidden, true);
  assert.equal(panel.hidden, false);
  assert.match(panel.innerHTML, /Logs by operator/);
  assert.match(panel.innerHTML, /Indexed entries<\/small><strong>2</);
  assert.match(panel.innerHTML, /&lt;Google&gt;/);
  const clickChart = (chart) =>
    panel.onclick({ target: { closest: () => ({ dataset: { chart } }) } });
  const month = panel.innerHTML.match(
    /title="Sep 2027 · 2 entries" data-chart="(\d+)"/,
  );
  assert.ok(month);
  await clickChart(month[1]);
  assert.match(panel.innerHTML, /scope.test/);
  assert.match(panel.innerHTML, /other.test/);
  await clickChart("0");
  assert.match(panel.innerHTML, /Certificate expiry/);
  await clickChart("0");
  assert.ok(op);
  assert.match(panel.innerHTML, /Indexed entries by log/);
  await clickChart("0");
  assert.equal(op, "");
  const savedState = $("state").value;
  $("state").value = "usable";
  await $("analytics").click();
  assert.match(panel.innerHTML, /Logs<\/small><strong>60</);
  $("state").value = savedState;
  $("windows").click();
  assert.equal(panel.hidden, true);
  assert.equal($("index").value, "5001");
  $("helpButton").getBoundingClientRect = () => ({
    left: 1284,
    width: 30,
    bottom: 40,
  });
  $("hint").showPopover();
  assert.equal($("aboutApp").hidden, true);
  $("showAbout").click();
  assert.equal($("helpTopics").hidden, true);
  assert.equal($("aboutApp").hidden, false);
  assert.equal($("aboutDirectory").textContent, $("summary").textContent);
  assert.match($("aboutCoverage").textContent, /logs · .* operators/);
  $("showHelp").click();
  assert.equal($("helpTopics").hidden, false);
  assert.equal($("hint").style["--help-tip"], "23px");
  assert.equal($("hint").style["--help-top"], "52px");
  $("query").click();
  await settle();
  assert.match($("coverage").textContent, /166 logs/);
  assert.ok($("criteria").hidden);
  assert.match($("found").innerHTML, /scope.test/);
  assert.match($("found").innerHTML, /other.test/);
  $("findText").value = "google";
  $("findText").oninput();
  await settle();
  assert.match($("found").innerHTML, /<mark>Google<\/mark>/);
  assert.match($("found").innerHTML, /Log · Google/);
  assert.match($("found").innerHTML, /Issuer · &lt;<mark>Google<\/mark>&gt;/);
  assert.match(
    $("found").innerHTML,
    /^<button data-hit="0"><strong>scope.test/,
  );
  $("findField").value = "issuer";
  $("findField").onchange();
  await settle();
  assert.doesNotMatch($("found").innerHTML, /Log · Google/);
  $("resetFind").click();
  $("findText").value = "alternate";
  $("findText").oninput();
  await settle();
  assert.match(
    $("found").innerHTML,
    /DNS name · <mark>alternate<\/mark>.example/,
  );
  $("findText").value = "ab:cd:ef:12";
  $("findText").oninput();
  await settle();
  assert.match($("found").innerHTML, /Fingerprint · <mark>abcdef12<\/mark>/);
  $("findText").value = "";
  $("advanced").click();
  $("resultType").value = "current";
  $("resultType").onchange();
  await settle();
  assert.match($("found").innerHTML, /scope.test/);
  assert.doesNotMatch($("found").innerHTML, /other.test/);
  $("resultType").value = "";
  $("resultType").onchange();
  await settle();
  assert.match($("coverage").textContent, /2 indexed entries/);
  assert.ok($("findCT").open);
  const editor = $("findText"),
    menu = $("filterChoices");
  function enterFilter(text, caret = text.length) {
    editor.value = text;
    editor.selectionStart = caret;
    editor.oninput();
  }
  const press = (key) => editor.onkeydown({ key, preventDefault() {} });
  const quickFields = $("quickFields"),
    catalog = $("fieldCatalog");
  const pickField = (target, key) =>
    target.onclick({
      currentTarget: target,
      target: { closest: () => ({ dataset: { field: key } }) },
    });
  enterFilter("");
  assert.match(quickFields.innerHTML, /data-field="issuer"/);
  $("browseFields").click();
  assert.equal(catalog.hidden, false);
  assert.equal((catalog.innerHTML.match(/data-field=/g) || []).length, 20);
  assert.match(catalog.innerHTML, /Signature algorithm/);
  assert.match(catalog.innerHTML, /Log state/);
  pickField(catalog, "type");
  assert.equal(editor.value, "type:");
  assert.equal(menu.hidden, false);
  assert.equal(catalog.hidden, true);
  enterFilter("google iss");
  assert.match(quickFields.innerHTML, /data-field="issuer"/);
  pickField(quickFields, "issuer");
  assert.equal(editor.value, "google issuer:");
  assert.match(quickFields.innerHTML, /Encrypt/);
  $("browseFields").click();
  pickField(catalog, "state");
  assert.equal(editor.value, "google state:");
  enterFilter("signature");
  assert.match(quickFields.innerHTML, /data-field="algorithm"/);
  enterFilter("serial:");
  assert.match(quickFields.innerHTML, /00ab12/);
  enterFilter('issuer:"type:"');
  assert.ok(menu.hidden);
  enterFilter("issuer:");
  assert.ok(menu.hidden);
  enterFilter('issuer:"Let’s Encrypt" type:');
  assert.equal(menu.hidden, false);
  assert.match(menu.innerHTML, />cert</);
  assert.match(menu.innerHTML, />precert</);
  await press("ArrowUp");
  assert.equal(editor["aria-activedescendant"], "filterChoice1");
  await press("Enter");
  assert.equal(editor.value, 'issuer:"Let’s Encrypt" type:precert ');
  assert.ok(menu.hidden);
  enterFilter("api:st type:cert", 6);
  assert.match(menu.innerHTML, /Static CT/);
  menu.onclick({ target: { closest: () => ({ dataset: { choice: "0" } }) } });
  assert.equal(editor.value, 'api:"Static CT" type:cert');
  enterFilter("state:re");
  assert.match(menu.innerHTML, /Rejected/);
  await press("Escape");
  assert.ok(menu.hidden);
  assert.equal(editor.value, "state:re");
  enterFilter("curve:");
  assert.match(menu.innerHTML, /P-256/);
  enterFilter("signingcurve:p-38");
  assert.match(menu.innerHTML, /P-384/);
  enterFilter("algorithm:");
  assert.match(menu.innerHTML, /SHA256-RSA/);
  await press("Tab");
  assert.equal(editor.value, "algorithm:SHA256-RSA ");
  delete editor.selectionStart;
  $("findText").value = 'https://example.test aa:bb "issuer:example"';
  $("findText").oninput();
  assert.equal($("querySyntax").innerHTML, "");
  $("findText").value = "Issuer:“A <B> & C” type:";
  $("findText").oninput();
  assert.equal(
    $("querySyntax").innerHTML,
    '<span class="queryKey">Issuer:</span><span class="queryValue">“A &lt;B&gt; &amp; C”</span> <span class="queryKey">type:</span><span class="queryValue"></span>',
  );
  $("findText").value = `issuer:"Let's Encrypt" type:precert`;
  $("findText").oninput();
  await settle();
  assert.equal(
    $("querySyntax").innerHTML,
    '<span class="queryKey">issuer:</span><span class="queryValue">&quot;Let&#39;s Encrypt&quot;</span> <span class="queryKey">type:</span><span class="queryValue">precert</span>',
  );
  assert.match($("found").innerHTML, /0 indexed precertificates/);
  await ctIndex.save(other, [
    { ...cert, Issuer: "CN=R13,O=Let's Encrypt,C=US" },
  ]);
  $("findText").oninput();
  await settle();
  assert.match(
    $("found").innerHTML,
    /Issuer · CN=R13,O=<mark>Let&#39;s Encrypt<\/mark>/,
  );
  $("findField").value = "issuer";
  $("findText").value = "issuer:“Let’s Encrypt” type:precert";
  $("findField").onchange();
  await settle();
  assert.match($("found").innerHTML, /Type · <mark>precert<\/mark>/);
  $("resetFind").click();
  $("findText").value = `serial:00 AB 12 issuer:"Let's Encrypt"`;
  $("findText").oninput();
  await settle();
  assert.match($("found").innerHTML, /Serial · <mark>ab12<\/mark>/);
  assert.ok(
    $("querySyntax").innerHTML.includes(
      '<span class="queryValue">00 AB 12</span>',
    ),
  );
  assert.equal($("serialLookup").href, "https://crt.sh/?serial=00ab12");
  assert.equal($("serialLookup").hidden, false);
  assert.equal(serialHex("dec:18446744073709551617"), "10000000000000001");
  assert.equal(serialLookup(["issuer:google"]), null);
  assert.equal(serialLookup(["serial:123"]), "0123");
  $("findText").value = "other.test";
  $("findText").oninput();
  await settle();
  assert.doesNotMatch($("found").innerHTML, /scope.test/);
  assert.match($("found").innerHTML, /other.test/);
  fetch = async (url) => {
    const start = Number(
      new URL(url, "http://localhost").searchParams.get("index"),
    );
    return { ok: true, json: async () => [{ ...sample, Index: start }] };
  };
  $("found").onclick({
    target: { closest: () => ({ dataset: { hit: "0" } }) },
  });
  await settle();
  assert.equal(selectedLog, other);
  assert.equal($("index").value, "123");
  assert.match($("entry").innerHTML, /Certificate #123/);
  $("query").click();
  $("resultType").value = "current";
  $("resultType").onchange();
  $("scanLogs").value = "current";
  $("scanLogs").onchange();
  $("scanStart").value = "10";
  $("scanCount").value = "4097";
  await $("scanRange").click();
  assert.match($("scanNote").textContent, /valid start/);
  $("scanCount").value = "4";
  await $("scanRange").click();
  assert.equal($("scanStart").value, "14");
  assert.match($("scanNote").textContent, /4 entries read/);
  assert.equal($("stopScan").hidden, true);
  $("resultType").value = "";
  $("resultType").onchange();
  $("scanLogs").value = "all";
  $("scanLogs").onchange();
  assert.match($("collectHint").textContent, /166 logs/);
  $("closeFind").click();
  const saved = [];
  await collectEntries(
    other,
    254,
    258,
    new AbortController().signal,
    async (rows) => saved.push(...rows.map((r) => r.Index)),
  );
  assert.deepEqual(saved, [254, 255, 256, 257]);
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    collectEntries(other, 1, 5, aborted.signal, () => {}),
    { name: "AbortError" },
  );
  assert.deepEqual(
    await recentRange(
      { kind: "Static CT", info: { final_tree_head: { tree_size: 600 } } },
      new AbortController().signal,
    ),
    [480, 512],
  );
  await ctIndex.clear();
  const pages = [];
  fetch = async (url) => {
    pages.push(url);
    return {
      ok: true,
      json: async () => ({
        next: pages.length,
        more: pages.length === 1,
        pages: [
          { id: other.raw.log_id, rows: [sample] },
          { id: "unknown", rows: [sample] },
        ],
      }),
    };
  };
  await syncStartupIndex(ctIndex, () => {}, new AbortController().signal);
  assert.deepEqual(pages, ["/ct-api/index?after=0", "/ct-api/index?after=1"]);
  for await (const batch of ctIndex.batches()) {
    assert.equal(batch.length, 1);
    assert.equal(batch[0].log, other.raw.log_id);
    assert.equal(batch[0].Issuer, "<Google>");
  }

  $("findCT").close();
  document.keydown({
    key: "L",
    shiftKey: true,
    metaKey: true,
    preventDefault() {},
  });
  assert.equal($("findCT").open, false);
  assert.ok($("locate").open);
  const browser = $("exportBrowser");
  assert.equal(browser.value, "other");
  $("exportGuide").hidden = true;
  $("exportHelp").click();
  assert.equal($("exportGuide").hidden, false);
  for (const [name, expected] of [
    ["chrome", "Base-64"],
    ["edge", "Base-64"],
    ["firefox", "PEM (chain)"],
    ["safari", "Add issuer"],
    ["mobile", "Transfer"],
    ["other", "full chain"],
  ]) {
    browser.value = name;
    browser.onchange();
    assert.ok($("locateForm").hidden);
    $("exportImage").click();
    assert.match($("exportProgress").textContent, /Step 2/);
    $("exportBack").click();
    assert.match($("exportProgress").textContent, /Step 1/);
    const count = Number($("exportProgress").textContent.split(" ").pop());
    let copy = "";
    for (let i = 0; i < count; i++) {
      assert.match($("exportImage").innerHTML, /<svg.*viewBox/);
      assert.match($("exportImage").innerHTML, /focusGlow/);
      copy +=
        $("exportHeading").textContent + " " + $("exportCopy").textContent;
      if (i < count - 1) $("exportNext").click();
    }
    assert.ok(copy.includes(expected));
    assert.equal($("exportNext").textContent, "Choose file…");
  }
  $("exportSteps").onclick({
    target: { closest: () => ({ dataset: { step: "0" } }) },
  });
  assert.match($("exportProgress").textContent, /Step 1/);
  let cancelled = false;
  $("locate").oncancel({
    preventDefault() {
      cancelled = true;
    },
  });
  assert.ok(cancelled && $("exportGuide").hidden && !$("locateForm").hidden);
  $("exportHelp").click();
  $("exportSteps").onclick({
    target: { closest: () => ({ dataset: { step: "2" } }) },
  });
  assert.equal($("exportNext").textContent, "Choose file…");
  let picked = false;
  $("certificateFile").onclick = () => {
    picked = true;
  };
  $("exportNext").click();
  assert.ok(picked);
  assert.equal($("locateForm").hidden, false);
  $("certificateFile").files = [{ name: "site.pem" }];
  $("issuerFile").files = [];
  $("certificateFile").onchange();
  assert.ok($("exportGuide").hidden);
  assert.equal($("certName").textContent, "site.pem");
  $("togglePaste").click();
  assert.equal($("certificateText").hidden, false);
  $("certificateFile").files = [];
  $("clearCert").click();
  assert.ok($("certificateText").hidden);
  const modes = $("locateModes");
  modes.children = ["website", "certificate", "hash"].map((mode) => ({
    dataset: { mode },
    setAttribute() {},
  }));
  const switchTo = (i) =>
    modes.onclick({ target: { closest: () => modes.children[i] } });
  assert.match($("lookupSteps").innerHTML, /Website.*[\s\S]*TLS chain[\s\S]*CT logs[\s\S]*Sightings/);
  assert.equal($("lookupSteps").hidden, true);
  $("websiteName").value = "https://example.com/private";
  await $("runLocate").click();
  assert.match($("locateStatus").textContent, /hostname/);
  const pemChain = btoa("-----BEGIN CERTIFICATE-----");
  const websiteCalls = [];
  const member = CommonName => ({
    Root: CommonName === "Local root",
    PublicKey: CommonName === "Local root" ? "RSA · 2048 bits" : "ECDSA · P-384",
    Subject: { CommonName }, Issuer: { CommonName: "issuer" }, Fingerprint: CommonName, IsCA: CommonName !== "example.com",
    From: "2025-01-01T00:00:00Z", Until: "2027-01-01T00:00:00Z",
  });
  fetch = async (path, options) => {
    websiteCalls.push(path);
    if (path === "/ct-api/website") {
      assert.equal(JSON.parse(options.body).Host, "example.com");
      return Response.json({ Host: "example.com", Certificate: pemChain,
        Certificates: [member("example.com"), member("issuer")],
        TrustAnchor: member("Local root"), Calls: [
        { Method: "GET", Target: "https://family.cloudflare-dns.com/dns-query?name=example.com&type=A", StartMS: 0, DurationMS: 10, Status: "200" },
        { Method: "DNS", Target: "example.com.", StartMS: 0, DurationMS: 24, Status: "Resolved" },
        { Method: "TLS", Target: "example.com:443", StartMS: 24, DurationMS: 135, Status: "Verified" },
      ], Subjects: ["CN=example.com", "CN=issuer"], Retrieved: new Date().toISOString() });
    }
    assert.equal(JSON.parse(options.body).Certificate, pemChain);
    return Response.json({ Subject: "CN=example.com", Calls: [
      { Method: "GET", Target: "https://log.example/ct/v1/get-sth", StartMS: 2, DurationMS: 35, Status: "429" },
    ], Results: [{ Error: "Unavailable", LogID: "missing" }] });
  };
  $("websiteName").value = "Example.com";
  await $("runLocate").click();
  assert.deepEqual(websiteCalls, ["/ct-api/website", "/ct-api/locate"]);
  assert.match($("chainCertificate").innerHTML, /Local root[\s\S]*>Root<[\s\S]*issuer[\s\S]*example.com/);
  assert.match($("certificateFields").innerHTML, /Leaf certificate/);
  $("chainCertificate").onchange({target: { value: "2", closest: () => null }});
  assert.match($("certificateFields").innerHTML, /Local root[\s\S]*Server trust anchor/);
  assert.ok($("websiteChain").innerHTML.includes(pemChain));
  assert.match($("websiteChain").innerHTML, /Save PEM chain/);
  assert.match($("websiteChain").innerHTML, /View in Issuers/);
  await $("issuers").click();
  assert.match($("issuerOutline").innerHTML, /Local root[\s\S]*>RSA 2048<[^]*>Root<[^]*>ECDSA P-384<[^]*Intermediate[\s\S]*example.com/);
  assert.match($("issuerOutline").innerHTML, /Remove example\.com from this tab[^>]*><svg[^>]*><use href="#glyph-minus-circle"\/><\/svg><\/button><small>Leaf<\/small>/);
  assert.match($("issuerInfo").innerHTML, /Remove example\.com from this tab[\s\S]*Leaf certificate/);
  assert.doesNotMatch($("issuerInfo").innerHTML, /BEGIN CERTIFICATE/);
  const chainRoot = member("Local root");
  const alternate = issuerPaths([
    { path: [chainRoot, member("issuer"), member("example.com")] },
    { path: [chainRoot, { ...member("issuer"), Fingerprint: "other-key" }, member("second.test")] },
  ]);
  assert.equal(alternate.size, 1);
  assert.equal(alternate.get("Local root").children.size, 2);
  issuerView.clear();
  await $("issuers").click();
  assert.doesNotMatch($("issuerOutline").innerHTML, /Local root/);
  const submitIssuer = () => $("issuerWebsiteForm").onsubmit({ preventDefault() {} });
  const previousLookup = $("websiteChain").innerHTML;
  const previousFetch = fetch;
  $("issuerFilter").value = "saved-filter";
  $("issuerFilter").oninput();
  assert.equal($("issuerWebsiteForm").hidden, false);
  $("issuerHost").value = "https://invalid.example/path";
  await submitIssuer();
  assert.match($("issuerProgress").textContent, /hostname/);
  assert.equal($("issuerWebsiteForm").hidden, false);
  let complete;
  fetch = () => new Promise(resolve => { complete = resolve; });
  $("issuerHost").value = "cancelled.test";
  const cancelledSite = submitIssuer();
  $("cancelIssuerSite").click();
  complete(Response.json({ Host: "cancelled.test", Certificates: [member("cancelled.test")], TrustAnchor: member("root") }));
  await cancelledSite;
  assert.equal($("issuerFilter").value, "saved-filter");
  assert.equal($("submitIssuerSite").hidden, false);
  const issuerCalls = [];
  fetch = async (path, options) => {
    issuerCalls.push(path);
    assert.equal(JSON.parse(options.body).Host, "new.test");
    return Response.json({ Host: "new.test", Certificates: [member("new.test"), member("issuer")],
      TrustAnchor: member("Local root"), Retrieved: new Date().toISOString() });
  };
  $("issuerHost").value = "new.test";
  await submitIssuer();
  assert.deepEqual(issuerCalls, ["/ct-api/website"]);
  assert.equal($("submitIssuerSite").hidden, false);
  assert.equal($("issuerPanel").hidden, false);
  assert.match($("issuerInfo").innerHTML, /new.test/);
  assert.doesNotMatch($("issuerOutline").innerHTML, /cancelled.test/);
  assert.match($("issuerInfo").innerHTML, /Remove new.test from this tab/);
  $("issuerCollapse").click();
  assert.doesNotMatch($("issuerOutline").innerHTML, /Remove new.test/);
  $("issuerExpand").click();
  assert.match($("issuerOutline").innerHTML, /Remove new.test/);
  issuerView.remember({ Host: "shared.test", Certificates: [member("new.test"), member("issuer")],
    TrustAnchor: member("Local root"), Retrieved: new Date().toISOString() });
  const removeSite = host => {
    const button = $("issuerOutline").innerHTML.split('aria-label="Remove ' + host + ' from this tab"');
    assert.equal(button.length, 2);
    const issuerAction = button[0].split('data-issuer-action="').at(-1).split('"')[0];
    $("issuerPanel").onclick({target:{closest: () => ({dataset:{issuerAction}})}});
  };
  removeSite("new.test");
  assert.match($("issuerOutline").innerHTML, /Local root[\s\S]*shared.test/);
  assert.doesNotMatch($("issuerOutline").innerHTML, /Remove new.test/);
  removeSite("shared.test");
  assert.doesNotMatch($("issuerOutline").innerHTML, /Local root|shared.test/);
  assert.match($("issuerOutline").innerHTML, /Indexed issuer names/);
  assert.equal($("websiteChain").innerHTML, previousLookup);
  assert.equal($("websiteName").value, "Example.com");
  fetch = previousFetch;
  $("windows").click();
  const traceHTML = $("activityRows").innerHTML;
  assert.match(traceHTML, /DNS filter · A/);
  assert.match(traceHTML, /DNS example.com/);
  assert.match(traceHTML, /TLS example.com:443/);
  assert.match(traceHTML, /135 ms/);
  assert.match(traceHTML, /GET https:\/\/log.example\/ct\/v1\/get-sth/);
  assert.match(traceHTML, /429/);
  assert.ok(!traceHTML.includes(pemChain));
  assert.match($("activitySummary").textContent, /1 log request · Failed call/);
  assert.match($("activityTime").textContent, /total/);
  assert.equal($("lookupSteps")["data-step"], "website-results-false");
  assert.equal($("activityRows").hidden, true);
  $("toggleRequests").click();
  assert.equal($("activityRows").hidden, false);
  assert.equal($("requestLabel").textContent, "Show sightings");
  $("lookupBack").click();
  assert.equal($("activityRows").hidden, true);
  assert.equal($("lookupBack").hidden, false);
  $("lookupBack").click();
  assert.equal($("lookupBack").hidden, true);
  assert.equal($("locateInputs").hidden, false);
  assert.equal($("websiteName").value, "Example.com");
  switchTo(1);
  assert.doesNotMatch($("lookupSteps").innerHTML, /TLS chain/);
  const upload = new TextEncoder().encode(atob(pemChain));
  $("certificateFile").files = [{
    name: "chain.pem", size: upload.length, arrayBuffer: async () => upload.buffer,
  }];
  $("certificateFile").onchange();
  await $("runLocate").click();
  assert.deepEqual(websiteCalls.slice(2), ["/ct-api/locate"]);
  assert.match($("activityRows").innerHTML, /POST .*locate/);
  assert.doesNotMatch($("activityRows").innerHTML, /TLS handshake|website|BEGIN CERTIFICATE/);
  $("lookupBack").click();
  let pipe;
  const utf8 = new TextEncoder();
  fetch = async (path, options) => {
    assert.equal(options.headers.Accept, "application/x-ndjson");
    return new Response(new ReadableStream({start(c) { pipe = c; }}),
      {headers: {"Content-Type": "application/x-ndjson"}});
  };
  const pending = $("runLocate").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  const call = { Method: "GET", Target: "https://ct.example/ct/v1/get-proof-by-hash", Status: "Running", StartMS: 0, DurationMS: 0 };
  const wire = utf8.encode(JSON.stringify({ ID: 0, Call: call }) + "\n");
  pipe.enqueue(wire.slice(0, 8));
  pipe.enqueue(wire.slice(8));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal($("lookupActivity").hidden, false);
  assert.equal($("locateInputs").hidden, true);
  assert.equal($("activityStage").textContent, "Fetching the inclusion proof…");
  assert.match($("activityRows").innerHTML, /Running/);
  assert.equal($("lookupSteps").hidden, false);
  assert.equal($("lookupSteps")["data-step"], "certificate-logs-false");
  assert.equal($("callEndpoint").textContent, call.Target);
  assert.equal($("callMethod").textContent, "GET");
  assert.equal($("activityRows").hidden, true);
  $("toggleRequests").click();
  assert.equal($("requestLabel").textContent, "Live view");
  assert.equal($("activityRows").hidden, false);
  call.Status = "200";
  call.DurationMS = 89;
  const apple = {Subject: "SERIALNUMBER=C0806592,CN=apple.com,O=Apple Inc.,L=Cupertino",
    CommonName: "apple.com", Organization: ["Apple Inc."], Calls: [call], Results: []};
  const leafInfo = {
    Subject: { CommonName: "apple.com", DistinguishedName: apple.Subject },
    Issuer: { CommonName: "Example <CA>", DistinguishedName: "CN=Example <CA>" }, Serial: "deadbeef", DNS: ["apple.com", "www.apple.com"],
    From: "2025-01-01T00:00:00Z", Until: "2026-01-01T00:00:00Z",
    Fingerprint: "aa".repeat(32), PublicKey: "ECDSA · P-256", Version: 3,
  };
  apple.Certificates = [leafInfo, {...leafInfo, Subject: leafInfo.Issuer, IsCA: true, Serial: "f00d"}];
  pipe.enqueue(utf8.encode(JSON.stringify({ ID: 0, Call: call }) + "\n" + JSON.stringify({Result: apple}) + "\n"));
  pipe.close();
  await pending;
  assert.equal($("requestLabel").textContent, "Show sightings");
  $("toggleRequests").click();
  assert.equal($("lookupSteps")["data-step"], "certificate-results-false");
  assert.equal($("lookupSubject").textContent, "apple.com");
  assert.equal($("lookupOrganization").textContent, "Apple Inc.");
  assert.doesNotMatch($("sightings").innerHTML, /SERIALNUMBER=C0806592/);
  assert.match($("lookupSummary").textContent, /No embedded timestamps/);
  assert.equal($("issueHistoryTab").hidden, false);
  assert.equal($("browserPolicyTab").hidden, false);
  assert.equal($("proofExportTab").hidden, true);
  assert.equal($("issueHistory").hidden, true);
  assert.equal($("browserPolicy").hidden, true);
  assert.equal($("inspectCertificate").hidden, false);
  $("inspectCertificate").click();
  assert.equal($("certificateDrawer").hidden, false);
  assert.equal($("chainPicker").hidden, false);
  assert.match($("certificateFields").innerHTML, /SERIALNUMBER=C0806592/);
  assert.match($("certificateFields").innerHTML, /Example &lt;CA&gt;/);
  assert.match($("certificateFields").innerHTML, /ECDSA · P-256/);
  assert.match($("certificateFields").innerHTML, /Alternative names · 2/);
  assert.match($("chainCertificate").innerHTML, /data-depth="0"[\s\S]*Example &lt;CA&gt;[\s\S]*data-depth="1"[\s\S]*value="0" checked[\s\S]*apple.com/);
  // Radio inputs bubble through the drawer before the selection changes.
  const selectCertificate = value => {
    const target = { value };
    target.closest = selector => selector === "#certificateDrawer" ? $("certificateDrawer") : null;
    for (const element of [target, $("chainPicker"), $("certificateDrawer"), $("locate")])
      element.oninput?.({ target });
    assert.equal($("certificateDrawer").hidden, false);
    assert.equal($("lookupResults").hidden, false);
    assert.equal($("locateInputs").hidden, true);
    $("chainCertificate").onchange({ target });
  };
  selectCertificate("1");
  await $("issueHistoryTab").click();
  assert.equal($("certificateTitle").textContent, "apple.com");
  assert.equal($("certDetails").hidden, true);
  $("certDetailsTab").click();
  assert.equal($("certDetails").hidden, false);
  assert.match($("certificateFields").innerHTML, /CA certificate/);
  assert.match($("certificateFields").innerHTML, /f00d/);
  assert.doesNotMatch($("certificateFields").innerHTML, /deadbeef/);
  selectCertificate("0");
  assert.match($("certificateFields").innerHTML, /deadbeef/);
  $("locate").oncancel({preventDefault() {}});
  assert.equal($("certificateDrawer").hidden, true);
  assert.equal($("lookupResults").hidden, false);
  assert.match($("activityRows").innerHTML, /89 ms/);
  assert.doesNotMatch($("activityRows").innerHTML, /Running/);
  $("lookupBack").click();
  const cancelledLookup = $("runLocate").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  $("cancelLookup").click();
  pipe.close();
  await cancelledLookup;
  assert.equal($("lookupActivity").hidden, true);
  assert.equal($("lookupSteps").hidden, true);
  assert.equal($("lookupSteps")["data-step"], "certificate-source-false");
  assert.equal($("certificateFile").files[0].name, "chain.pem");
  switchTo(0);
  fetch = async path => path === "/ct-api/website"
    ? Response.json({ Host: "example.com", Certificate: pemChain, Certificates: [leafInfo],
      Subjects: ["CN=example.com"], Retrieved: new Date().toISOString() })
    : new Response("Unavailable", {status: 503});
  await $("runLocate").click();
  assert.match($("lookupSummary").textContent, /TLS chain retrieved/);
  $("inspectCertificate").click();
  assert.equal($("certificateDrawer").hidden, false);
  assert.equal($("chainPicker").hidden, true);
  assert.match($("certificateFields").innerHTML, /deadbeef/);
  $("closeCertificate").click();
  $("lookupBack").click();
  switchTo(1);
  const packets = [];
  const targetLog = logs.find(
    (l) => l.kind === "RFC 6962" && l.state === "usable",
  );
  const staticLog = logs.find((l) => l.kind === "Static CT");
  $("certificateText").value = "-----BEGIN PRIVATE KEY-----";
  $("certificateFile").files = $("issuerFile").files = [];
  await $("runLocate").click();
  assert.match($("locateStatus").textContent, /private keys/);
  fetch = async (url, options) => {
    assert.equal(url, "/ct-api/locate");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.redirect, "error");
    const query = JSON.parse(options.body);
    packets.push(query);
    return {
      ok: true,
      json: async () => ({
        Subject: "CN=*.google.com",
        Issuer: "CN=Test <CA>",
        Fingerprint: "fa".repeat(32),
        Results: [
          {
            LogID: targetLog.raw.log_id,
            Proof: { Index: 1, Size: 2, Root: "root", Path: ["other"] },
            Entry: { ...sample, Index: 1, LeafHash: "ab".repeat(32) },
          },
          { LogID: staticLog.raw.log_id, Error: "<missing>" },
          {
            LogID: targetLog.raw.log_id,
            Error: "Add the issuing certificate to resolve this RFC 6962 SCT.",
          },
        ].filter(result => !query.LogID || result.LogID === query.LogID && result.Proof),
      }),
    };
  };
  $("certificateText").value = "test certificate";
  await $("runLocate").click();
  assert.equal(atob(packets[0].Certificate), "test certificate");
  assert.match($("sightings").innerHTML, /&lt;missing&gt;/);
  assert.equal($("lookupSubject").textContent, "*.google.com");
  assert.equal($("lookupSummary").textContent, "1 of 3 embedded timestamps verified");
  assert.equal($("lookupSummary").className, "");
  assert.ok($("locateInputs").hidden);
  assert.match($("sightings").innerHTML, /Test &lt;CA&gt;/);
  assert.match(
    $("sightings").innerHTML,
    /Add issuer[\s\S]+Certificate fingerprint/,
  );
  assert.match($("lookupEntries").innerHTML, /View proof/);
  assert.equal($("lookupTimeline").hidden, false);
  let issuerPicked = false;
  $("issuerFile").onclick = () => {
    issuerPicked = true;
  };
  $("sightings").onclick({
    target: { closest: () => ({ dataset: { issuer: "" } }) },
  });
  assert.ok(issuerPicked);
  $("issuerFile").files = [{ name: "issuer.cer" }];
  $("issuerFile").onchange();
  assert.ok($("lookupResults").hidden);
  assert.equal($("certificateText").value, "test certificate");
  $("issuerFile").files = [];

  switchTo(2);
  assert.match($("lookupSteps").innerHTML, /Leaf hash/);
  assert.doesNotMatch($("lookupSteps").innerHTML, /TLS chain/);
  $("locateLog").value = staticLog.raw.log_id;
  $("locateLog").onchange();
  assert.equal($("locateIndexLabel").hidden, false);
  $("locateHash").value = "ab".repeat(32);
  await $("runLocate").click();
  assert.equal(packets.length, 1);
  $("locateLog").value = targetLog.raw.log_id;
  $("locateLog").onchange();
  await $("runLocate").click();
  assert.equal($("lookupSummary").textContent, "Inclusion verified");
  assert.equal($("lookupSummary").className, "allVerified");
  assert.equal(packets[1].Hash, "ab".repeat(32));
  assert.equal(packets[1].LogID, targetLog.raw.log_id);
  const locatedRow = $("lookupEntries").innerHTML.split("</li>").find(row => row.includes(">Located<"));
  assert.ok(locatedRow.includes(targetLog.raw.description));
  const visit = locatedRow.match(/data-visit="(\d+)"/)[1];
  await $("lookupEntries").onclick({
    target: { closest: selector => selector === "[data-visit]" ? { dataset: { visit } } : null },
  });
  assert.match($("entry").innerHTML, /Back to Locate results/);
  const savedTimeline = $("lookupEntries").innerHTML;
  $("entry").onclick({
    target: { closest: () => ({ classList: { contains: name => name === "showSightings" } }) },
  });
  assert.ok($("locate").open);
  assert.equal($("lookupEntries").innerHTML, savedTimeline);
  assert.equal(packets.length, 2);
  $("locate").close();
  assert.equal(selectedLog, targetLog);
  assert.equal($("index").value, "1");
  assert.match($("entry").innerHTML, /Verified inclusion proof/);
  assert.match($("entry").innerHTML, /Verified head/);
  assert.match(
    $("entry").innerHTML,
    /id="entryGuide" popover.*Reading the Merkle tree/,
  );
  assert.match(
    $("entry").innerHTML,
    /Verification details[\s\S]*Certificate trust[\s\S]*Unchecked/,
  );
  assert.doesNotMatch(
    $("entry").innerHTML.split('class="record"')[1],
    /Squares represent|How to read|Inclusion checks do not/,
  );
  assert.equal(packets.length, 2);
  await ctIndex.clear();
  await ctIndex.save(targetLog, [{ ...sample, Index: 1 }]);
  await $("analytics").click();
  const algorithm = panel.innerHTML.match(
    /title="SHA256-RSA" data-chart="(\d+)"/,
  );
  assert.ok(algorithm);
  await clickChart(algorithm[1]);
  assert.match(panel.innerHTML, /scope.test/);
  await clickChart("1");
  assert.equal(panel.hidden, true);
  assert.equal(selectedLog, targetLog);
  assert.equal($("index").value, "1");
  assert.match($("entry").innerHTML, /Verified inclusion proof/);
}

async function hostedDateSearch() {
  const calls = [], queries = [];
  ctx.fetch = async (url,options) => {
    calls.push(url);
    if (url === "/ct-api/index?after=0") return Response.json({snapshots:[]});
    if (url === "/ct-api/index?days") return Response.json(["2026-12-01","2026-11-30","2026-11-29"]);
    assert.equal(url,"/ct-api/history");
    const query = JSON.parse(options.body);
    assert.deepEqual(query.terms,["dns:example.test"]);
    queries.push([query.day, query.cursor]);
    if (query.day === "2026-12-01")
      return Response.json({total:0,scanned:50,results:[]});
    const id = Object.keys(query.scope)[0];
    return Response.json({total:query.day === "2026-11-30" ? 2 : 1,scanned:100,results:[{id,order:"x",row:{
      Index:10,Kind:"Certificate",Names:["example.test"]
    },reasons:[["dns","example.test","example.test"]]}]});
  };
  elements.archiveDate.replaceChildren = () => {};
  vm.runInContext('{ const hosted = true;\n' + fs.readFileSync("web/ct-search.js","utf8") + '\n}',ctx);
  elements.query.click();
  await new Promise(resolve=>setTimeout(resolve,50));
  elements.archiveDate.value="2026-11-30";
  await elements.archiveDate.onchange();
  elements.findText.value="dns:example.test";
  elements.findText.oninput();
  assert.deepEqual(calls.sort(),["/ct-api/index?after=0","/ct-api/index?days"]);
  await elements.scanArchive.click();
  assert.match(elements.found.innerHTML,/<mark>example.test<\/mark>/);
  assert.match(elements.coverage.textContent,/100 sampled entries/);
  assert.equal(calls.at(-1),"/ct-api/history");
  elements.archiveDate.value = "";
  await elements.archiveDate.onchange();
  assert.equal(elements.scanArchive.hidden, false);
  assert.equal(elements.scanArchive.disabled, false);
  assert.equal(queries.length, 1);
  await elements.scanArchive.click();
  assert.equal(elements.archiveDate.value, "all");
  assert.deepEqual(queries.slice(1), [["2026-12-01", null], ["2026-11-30", null]]);
  assert.match(elements.coverage.textContent, /150 sampled entries/);
  assert.match(elements.found.innerHTML, /example.test/);
  await elements.nextFind.click();
  assert.deepEqual(queries.at(-1), ["2026-11-30", "x"]);
  await elements.nextFind.click();
  assert.deepEqual(queries.at(-1), ["2026-11-29", null]);
  assert.equal(elements.nextFind.disabled, true);
  await elements.priorFind.click();
  assert.deepEqual(queries.at(-1), ["2026-11-30", "x"]);
  let pendingSignal;
  ctx.fetch = async (url, options) => {
    pendingSignal = options.signal;
    return new Response("", {status:429, headers:{"Retry-After":"60"}});
  };
  const paused = elements.scanArchive.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.match(elements.coverage.textContent, /paused/);
  elements.findText.value = "updated";
  elements.findText.oninput();
  await paused;
  assert.ok(pendingSignal.aborted);
  assert.equal(elements.found.innerHTML, "");
  for await (const rows of ctx.ctIndex.batches()) assert.equal(rows.length,0);
  console.log("CT interface logic and hosted date search passed");
}
