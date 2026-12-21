// DOM stand-ins exercise the event handlers without a browser or network.
const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const markup = fs.readFileSync("web/index.html", "utf8");
const toolbar = markup.match(/<header>[\s\S]*?<\/header>/)[0];
for (const name of ["query", "openLocate"]) {
  assert.ok(toolbar.includes('id="' + name + '"'));
  assert.equal(markup.split('id="' + name + '"').length, 2);
}
assert.doesNotMatch(markup, /id="locateHost"|data-mode="domain"/);
const elements = {};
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
  TextEncoder,
  assert,
});
for (const f of [
  "ct-data",
  "ct-reader",
  "ct-tree",
  "ct-navigation",
  "ct",
  "ct-measures",
  "ct-analytics",
  "ct-finder",
  "ct-search",
  "ct-export",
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
  console.log("CT interface logic passed"),
);
async function run() {
  assert.equal($("state").value, "usable");
  assert.equal($("analyticsPanel").hidden, true);
  assert.equal($("count").textContent, "60 logs");
  assert.equal(selectedLog.state, "usable");
  assert.equal($("rows")["data-single-state"], "true");
  assert.equal($("stateControl")["data-filtered"], "true");
  const flags = new Set();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 360));
  fetch = async (url) => {
    assert.match(url, /index=0&count=32/);
    return {
      ok: true,
      json: async () => [
        { Index: 0, Kind: "Certificate", Names: ["startup.test"] },
      ],
    };
  };
  await settle();
  assert.match($("numbers").innerHTML, /<strong>startup.test<\/strong>/);
  assert.match($("numbers").innerHTML, /class="entryLine"/);
  assert.equal($("index").value, "0");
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
  await $("next").onclick();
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
  await $("next").onclick();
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
  assert.match($("numbers").innerHTML, /#31</);
  let reads = 0;
  fetch = async (url) => {
    reads++;
    const start = reads === 1 ? 0 : 32;
    assert.ok(url.endsWith("index=" + start + "&count=32"));
    return {
      ok: true,
      json: async () =>
        [start, start + 1].map((Index) => ({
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
  assert.match($("entry").innerHTML, /Certificate #0/);
  tab("Tree");
  assert.match($("entry").innerHTML, /Final head/);
  await $("next").onclick();
  assert.match($("entry").innerHTML, /Merkle tree/);
  assert.match($("entry").innerHTML, /Certificate #1/);
  tab("Overview");
  assert.equal(reads, 1);
  assert.equal($("position").max, "3501950756");
  assert.equal($("pageCount").textContent, "2");
  assert.equal($("pageCount").title, "2 loaded on this page");
  $("entryFilter").value = "dns:alias.test #1";
  $("entryFilter").oninput();
  assert.match($("numbers").innerHTML, /alias.test/);
  assert.equal($("pageCount").textContent, "1 of 2");
  assert.equal($("indexNote").textContent, "");
  assert.equal(reads, 1);
  $("entryFilter").value = "no such entry";
  $("entryFilter").oninput();
  assert.match($("numbers").innerHTML, /No matches/);
  await $("later").click();
  assert.equal(reads, 2);
  assert.match($("entry").innerHTML, /Certificate #32/);
  assert.match($("numbers").innerHTML, /#32</);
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
    return {
      ok: true,
      json: async () =>
        Array.from({ length: 32 }, (_, i) => ({
          Index: first + i,
          Kind: "Certificate",
          Serial: "a",
        })),
    };
  };
  for (const n of ["6", "65", "650"]) {
    $("index").value = n;
    $("index").oninput();
  }
  await settle();
  assert.deepEqual(requests, [640]);
  assert.match($("entry").innerHTML, /Certificate #650/);
  $("position").value = "700";
  $("position").oninput();
  $("position").value = "750";
  $("position").oninput();
  await settle();
  assert.deepEqual(requests, [640, 736]);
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
  assert.equal(requests.at(-1), 1184);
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
  for (const mode of ["events", "windows"]) {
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
  for await (const rows of ctIndex.batches(selectedLog.raw.log_id)) {
    assert.equal(rows.length, 1);
    assert.ok(!("DER" in rows[0]) && !("Leaf" in rows[0]));
  }
  const panel = $("analyticsPanel");
  await $("analytics").click();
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
  modes.children = ["certificate", "hash"].map((mode) => ({
    dataset: { mode },
    setAttribute() {},
  }));
  const switchTo = (i) =>
    modes.onclick({ target: { closest: () => modes.children[i] } });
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
    packets.push(JSON.parse(options.body));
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
        ],
      }),
    };
  };
  $("certificateText").value = "test certificate";
  await $("runLocate").click();
  assert.equal(atob(packets[0].Certificate), "test certificate");
  assert.match($("sightings").innerHTML, /&lt;missing&gt;/);
  assert.equal($("lookupSubject").textContent, "*.google.com");
  assert.equal($("lookupSummary").textContent, "1 of 3 log entries verified");
  assert.ok($("locateInputs").hidden);
  assert.match($("sightings").innerHTML, /Test &lt;CA&gt;/);
  assert.match(
    $("sightings").innerHTML,
    /View proof[\s\S]+Add issuer[\s\S]+Certificate fingerprint/,
  );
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

  switchTo(1);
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
  assert.equal(packets[1].Hash, "ab".repeat(32));
  assert.equal(packets[1].LogID, targetLog.raw.log_id);
  $("sightings").onclick({
    target: { closest: () => ({ dataset: { sighting: "0" } }) },
  });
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
