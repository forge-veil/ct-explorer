"use strict";
function ctGlyph(name, size = 18, extra = "") {
  return `<svg aria-hidden="true" class="glyph ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24"><use href="#glyph-${name}"/></svg>`;
}
const $ = (id) => document.getElementById(id);
const hosted = location.hostname === "ct-explorer.app";
const source = "https://www.gstatic.com/ct/log_list/v3/all_logs_list.json";
const labels = {
  usable: "Usable",
  readonly: "Read-only",
  qualified: "Qualified",
  pending: "Pending",
  retired: "Retired",
  rejected: "Rejected",
  unknown: "Unspecified",
};
const notes = {
  usable: "Chrome recognizes this log for new submissions.",
  readonly:
    "The log has stopped accepting entries. Its final tree identifies the frozen record.",
  qualified: "Chrome has qualified the log. It has yet to reach usable status.",
  pending: "The log is under consideration for inclusion.",
  retired:
    "Chrome has retired this log. Earlier timestamps may still count under its policy.",
  rejected:
    "Signed certificate timestamps (SCTs) from this log do not count toward Chrome’s CT requirements.",
  unknown: "This directory gives no Chrome state for this log.",
};
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const date = (v) =>
  v
    ? new Date(v).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Undated";
const badge = (l) =>
  '<span class="badge ' + l.state + '">' + labels[l.state] + "</span>";
const flatten = (data) =>
  data.operators.flatMap((o) =>
    [...(o.logs || []), ...(o.tiled_logs || [])].map((raw) => {
      let state = Object.keys(raw.state || {})[0];
      if (!Object.hasOwn(labels, state)) state = "unknown";
      const info = raw.state?.[state] || {};
      return {
        raw,
        op: o.name,
        ...logParts(o.name, raw.description),
        state,
        info,
        time: info.timestamp,
        kind: raw.monitoring_url ? "Static CT" : "RFC 6962",
        start: raw.temporal_interval?.start_inclusive,
        end: raw.temporal_interval?.end_exclusive,
      };
    }),
  );
let data = ctSnapshot,
  logs = flatten(data),
  op = "",
  familyScope = "",
  events = false,
  activityView = false,
  analyzing = false,
  issuerMode = false,
  chosen = location.hash.slice(1),
  refreshed = false;
const bundled = new Map(logs.map((l) => [l.raw.name, l.raw.log_id]));
for (const [k, v] of Object.entries(labels))
  $("state").add(new Option(k === "usable" ? "Usable only" : v, k));
$("state").value = logs.find((l) => l.raw.name === chosen)?.state || "usable";
function render() {
  $("stateControl").setAttribute("data-filtered", String(!!$("state").value));
  $("rows").setAttribute("data-single-state", String(!!$("state").value));
  const term = $("query").value.trim().toLowerCase();
  const terms = searchTerms(term);
  const filtered = logs.filter(
    (l) =>
      (!$("state").value || l.state === $("state").value) &&
      (!$("kind").value || l.kind === $("kind").value) &&
      matchesLog(l, terms),
  );
  const visible = filtered.filter(
    (l) => (!op || l.op === op) && (!familyScope || l.family === familyScope),
  );
  const selected = visible.find((l) => l.raw.name === chosen) || visible[0];
  $("summary").textContent =
    "Chrome v" +
    data.version +
    " · " +
    date(data.log_list_timestamp) +
    (refreshed ? " (refreshed)" : " (bundled)");
  $("aboutDirectory").textContent = $("summary").textContent;
  $("aboutCoverage").textContent = logs.length + " logs · " + data.operators.length + " operators";
  const symbol = (all) => ctGlyph(all ? "library" : "folder", 18);
  const operators = [
    "",
    ...data.operators
      .map((o) => o.name)
      .filter((name) => name === op || filtered.some((l) => l.op === name)),
  ];
  $("operators").innerHTML = operators
    .map(
      (name, i) =>
        `<button aria-pressed="${op === name}" data-index="${i}">${symbol(!name)}${esc(name || "All operators")}<small>${filtered.filter((l) => !name || l.op === name).length}</small></button>`,
    )
    .join("");
  $("operators").onclick = (e) => {
    const b = e.target.closest("button");
    if (b) {
      familyScope = "";
      op = operators[b.dataset.index];
      render();
      $("operators").children[b.dataset.index].focus();
    }
  };
  $("count").textContent =
    visible.length + (visible.length === 1 ? " log" : " logs");
  $("explorer").setAttribute("data-analytics", String(analyzing));
  const issuers = analyzing && issuerMode;
  const section = issuers ? "issuers" : analyzing ? "analytics" : activityView ? "activity" : "ctLogs";
  $("sectionChoice").value = section;
  for (const id of ["ctLogs", "issuers", "activity", "analytics"])
    $(id).setAttribute("aria-pressed", section === id);
  $("logModes").hidden = section !== "ctLogs";
  $("issuerModes").hidden = !issuers;
  $("activityModes").hidden = section !== "activity";
  $("issuerPanel").hidden = !issuers;
  $("analyticsPanel").hidden = $("analysisSources").hidden = section !== "analytics";
  $("activityTip").hidePopover?.();
  $("windows").setAttribute("aria-pressed", !activityView && !events && !analyzing);
  $("rows").setAttribute("data-view", activityView ? "activity" : events ? "changes" : "expiry");
  $("events").setAttribute("aria-pressed", events && !analyzing);
  $("helpTitle").textContent = analyzing ? "Analytics" : activityView ? "Log activity"
    : events ? "Latest state changes" : "Expiry windows";
  if (issuers) {
    analyticsView.close();
    $("helpTitle").textContent = "Issuer hierarchy";
    $("viewHint").textContent = "Expand a CA to see its indexed issuances. Submitted chains reflect the filtered logs and do not establish browser trust. TLS paths are verified by Locate for website lookups in this tab and are independent of log filters.";
    return issuerView.open(visible);
  }
  issuerView.close();
  if (analyzing) {
    $("viewHint").textContent =
      "Observed uses reported tree sizes. Estimated samples random positions in measured logs. Indexed covers saved entries in this browser. One certificate may appear in several logs.";
    return analyticsView.open(visible);
  }
  analyticsView.close();
  $("viewHint").textContent = activityView
    ? "Select a count or bar, or press Enter on a log, for exact checks. Bars share a scale. Gaps indicate missing comparisons. A dot beside a count means partial coverage. Daily ranges cover completed UTC days."
    : events
    ? "Latest recorded state per log, newest first. Earlier transitions are absent from this list."
    : "Each bar shows the expiry dates a log covers. Empty years are skipped. State reflects Chrome’s current list.";
  const years = [
    ...new Set(
      filtered
        .filter((l) => l.start)
        .flatMap((l) => {
          const from = new Date(l.start).getUTCFullYear(),
            to = new Date(Date.parse(l.end) - 1).getUTCFullYear();
          return Array.from({ length: to - from + 1 }, (_, i) => from + i);
        }),
    ),
  ].sort();
  const pos = (v, end = false) => {
    const t = Date.parse(v),
      y = new Date(t - Number(end)).getUTCFullYear();
    return (
      (100 *
        (years.indexOf(y) +
          (t - Date.UTC(y, 0)) / (Date.UTC(y + 1, 0) - Date.UTC(y, 0)))) /
      years.length
    );
  };
  let html = activityView
    ? ctMeasures.activityHeader()
    : events
    ? '<div class="axis"><span>Log</span><span>State changed</span><span>State</span></div>'
    : '<div class="axis"><span>Log</span><div>' +
      years.map((y) => "<span>" + String(y) + "</span>").join("") +
      "</div><span>State</span></div>";
  if (events)
    visible.sort((a, b) => (b.time || "").localeCompare(a.time || ""));
  let group = "";
  for (const l of visible) {
    const g = events ? l.time?.slice(0, 7) || "Undated" : l.op;
    if (group !== g) {
      group = g;
      const title =
        events && group !== "Undated"
          ? new Date(group + "-01T00:00:00Z").toLocaleDateString("en", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })
          : group;
      html +=
        "<h3>" + (events ? "" : ctGlyph("folder", 17)) + esc(title) + "</h3>";
    }
    if (activityView) {
      const name = esc(l.raw.description.replace(l.op + " ", ""));
      html += `<button class="row ${l.state}" data-name="${esc(l.raw.name)}" data-log="${esc(l.raw.log_id)}"><span class="filename">${name}</span><span class="activityValues"></span></button>`;
      continue;
    }
    const detail = events
      ? date(l.time)
      : l.start
        ? `<svg viewBox="0 0 100 12" preserveAspectRatio="none" role="img" aria-label="${date(l.start)} to ${date(Date.parse(l.end) - 1)}"><title>${date(l.start)} – ${date(Date.parse(l.end) - 1)}</title><path d="M0 6H100" stroke="var(--line)"/>${years
            .slice(1)
            .map(
              (_, i) =>
                `<path d="M${(100 * (i + 1)) / years.length} 1v10" stroke="var(--line)" vector-effect="non-scaling-stroke"/>`,
            )
            .join(
              "",
            )}<rect x="${pos(l.start)}" y="3" width="${Math.max(0.8, pos(l.end, true) - pos(l.start))}" height="6" rx="1" fill="currentColor"/></svg>`
        : "No window";
    html += `<button class="row ${l.state}" data-name="${esc(l.raw.name)}" title="${esc(l.raw.description)}"><span class="filename">${esc(events ? l.raw.description : l.raw.description.replace(l.op + " ", ""))}</span><span>${detail}</span>${badge(l)}</button>`;
  }
  $("rows").scrollTop = 0;
  $("rows").innerHTML = visible.length
    ? html
    : '<p>No matching logs. <button id="reset">Clear filters</button></p>';
  if ($("reset"))
    $("reset").onclick = () => {
      familyScope = op = $("query").value = $("kind").value = "";
      $("state").value = "usable";
      render();
    };
  if (activityView) ctMeasures.drawActivity();
  select(selected);
  $("rows")
    .querySelector('.row[aria-pressed="true"]')
    ?.scrollIntoView({ block: "nearest" });
}
let selectedLog,
  cancelEntryRead = () => {};
function setupEntries(l, tree, field) {
  let timer, pending, fetchedHead, refreshTree;
  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    $("loadPage").setAttribute("aria-busy", "false");
    pending = null;
  }
  cancelEntryRead = cancel;

  const prev = $("prev"),
    next = $("next"),
    index = $("index"),
    read = $("read"),
    entry = $("entry"),
    trace = $("requestTrace"),
    tools = $("entryTools");
  const tiled = l.kind === "Static CT";
  const limit = tree?.tree_size ?? Number.MAX_SAFE_INTEGER;
  let latestEnd;
  const cache = new Map();
  const pageButton = $("loadPage"),
    rawLink = $("rawEntry"),
    picker = $("entryFile");
  const allowed = readEndpoints.has(l.raw.log_id);
  tools.open = !allowed;
  const hint = tiled
    ? "Only completed 256-entry tiles are available."
    : "Indices start at 0" +
      (tree ? " and end at " + (limit - 1).toLocaleString("en-US") : "") +
      ".";
  $("help").textContent = allowed
    ? hint
    : "This log has no bundled endpoint. Open a saved response below.";
  function rawURL(n, count) {
    rawLink.hidden = !allowed;
    if (allowed) rawLink.href = sourceURL(l, n, count);
  }
  const controls = () => {
    const n = Number(index.value);
    const valid = /^\d+$/.test(index.value) && n < limit;
    if (valid && n >= latestEnd) latestEnd = undefined;
    read.disabled = !valid || (!allowed && !cache.has(n));
    pageButton.disabled = !allowed || limit === 0;
    $("importEntry").disabled = picker.disabled = !valid;
    if (valid) rawURL(n, Math.min(32, limit - n));
    else rawLink.hidden = true;
    prev.disabled = read.disabled || n + 1 >= (latestEnd ?? limit);
    next.disabled = read.disabled || n === 0;
  };
  index.value = "0";
  index.disabled = false;
  controls();
  index.oninput = () => {
    cancel();
    pathFor(l);
    entry.textContent = "";
    trace.textContent = "";
    controls();
    if (picker.disabled) {
      $("indexNote").textContent = "Index outside this log’s range.";
      entry.textContent = "Choose a whole number in the entry range.";
    } else if (!read.disabled) timer = setTimeout(() => open(0), 300);
  };
  async function open(step, force = false, file = null) {
    if (!file && read.disabled) return;
    const n = Number(index.value) + step;
    if (!Number.isSafeInteger(n) || n < 0 || n >= limit) return;
    cancel();
    const request = (pending = new AbortController());
    const current = () => pending === request && entry.isConnected !== false;
    index.value = String(n);
    controls();
    $("numbers").showIndex(n);
    const cached = !file && !force && cache.has(n);
    const start = !file && !cached ? $("numbers").pageStart : n;
    const count = !file && !cached ? $("numbers").pageEnd - start : Math.min(32, limit - start);
    rawURL(start, count);
    trace.textContent = file ? "Imported file" : cached ? "In memory" : "";
    pathFor(l);
    entry.scrollTop = 0;
    entry.textContent = "Reading entry " + n + "…";
    async function load(first, size) {
      const records = await requestEntries(
        l,
        first,
        size,
        file,
        (message) => {
          if (current()) trace.textContent = message;
        },
        request.signal,
      );
      if (
        !records.length ||
        records.length > size ||
        records.some((r, i) => r.Index !== first + i)
      )
        throw Error("Unexpected entry range.");
      return records;
    }
    try {
      if (!cached) {
        pageButton.setAttribute("aria-busy", "true");
        $("indexNote").textContent = "Reading entries…";
        let records;
        try {
          records = await load(start, count);
        } catch (error) {
          if (!current() || file || tiled || count === 1 || !error.retrySingle)
            throw error;
          records = await load(n, 1);
        }
        if (!current()) return;
        // An RFC 6962 server can return a shorter range than requested.
        if (!file && !records.some((record) => record.Index === n)) {
          records.push(...(await load(n, 1)));
          if (!current()) return;
        }
        if (!file)
          globalThis.ctIndex?.save(l, records).catch(() => {
            $("notice").textContent =
              "Could not index this page. Check browser storage.";
          });
        if (file || cache.size + records.length > 256) cache.clear();
        for (const r of records)
          cache.set(r.Index, { record: r, imported: !!file });
      }
      if (!current()) return;
      $("numbers").updateRecords(cache);
      const { record: e, imported, proof } = cache.get(n);
      tools.open = false;
      refreshTree = showRecord(
        entry,
        e,
        imported,
        field,
        () =>
          merkleView(
            e,
            cache,
            proof
              ? { tree_size: proof.Size, sha256_root_hash: proof.Root, proof }
              : tree || fetchedHead,
            proof ? "Verified head" : tree ? "Final head" : "Fetched head",
            !proof &&
              !tree &&
              bundled.get(l.raw.name) === l.raw.log_id &&
              !imported,
            allowed && !imported
              ? (target) => {
                  index.value = String(target);
                  controls();
                  return open(0);
                }
              : null,
          ),
        proof,
        l,
      );

      pathFor(l, n);
    } catch (error) {
      if (!current()) return;
      $("indexNote").textContent = "Entry unavailable";
      tools.open = true;
      entry.textContent = error.message || "Check the log connection.";
    } finally {
      if (current()) {
        pageButton.setAttribute("aria-busy", "false");
        pending = null;
        controls();
      }
    }
  }
  async function latest() {
    cancel();
    const request = (pending = new AbortController());
    pageButton.setAttribute("aria-busy", "true");
    $("indexNote").textContent = "Finding latest entry…";
    try {
      const end = await readableEnd(l, request.signal);
      if (pending !== request) return;
      latestEnd = end;
      $("numbers").setEnd(end);
      if (!end) {
        index.value = "";
        controls();
        $("indexNote").textContent = tiled ? "No completed tile yet." : "This log is empty.";
        return;
      }
      index.value = String(end - 1);
      controls();
      return open(0, true);
    } catch (error) {
      if (pending !== request) return;
      $("indexNote").textContent = error instanceof VerificationRequired
        ? error.message : "Latest entry unavailable. Retry or enter an index.";
    } finally {
      if (pending === request) {
        pending = null;
        pageButton.setAttribute("aria-busy", "false");
      }
    }
  }
  pageButton.onclick = () => {
    if (!index.value || (!tree && Number(index.value) === latestEnd - 1)) return latest();
    const n = Number(index.value);
    if (!Number.isSafeInteger(n) || n < 0 || n >= limit || !index.value)
      index.value = String($("numbers").pageStart);
    controls();
    return open(0, true);
  };
  picker.onchange = () => {
    const file = picker.files[0];
    picker.value = "";
    if (file) return open(0, false, file);
  };
  read.onclick = () => {
    if (read.disabled) return;
    revealDetail();
    return open(0);
  };
  prev.onclick = () => open(1);
  next.onclick = () => open(-1);
  index.onkeydown = (e) => {
    if (e.key === "Enter") open(0);
  };
  return {
    cancel,
    updateHead(sth) {
      fetchedHead = sth;
      refreshTree?.();
    },
    queueLatest() {
      cancel();
      index.value = "";
      controls();
      $("numbers").innerHTML = "";
      $("earlier").disabled = $("later").disabled = true;
      timer = setTimeout(latest, 180);
    },
    queue(n, delay = 300) {
      cancel();
      timer = setTimeout(() => this.go(n), delay);
    },
    inspect(record, proof) {
      cache.set(record.Index, { record, proof, imported: false });
      entry.followTree = true;
      return this.go(record.Index);
    },
    go(n, force = false) {
      cancel();
      index.value = String(n);
      controls();
      return open(0, force);
    },
  };
}
function rejectionContext(l) {
  if (l.state !== "rejected") return "";
  const end = Date.parse(l.end),
    changed = Date.parse(l.time);
  let timing =
    "There are too few dates to compare the rejection with the log’s expiry window.";
  if (Number.isFinite(end) && Number.isFinite(changed)) {
    timing =
      changed >= end
        ? `The expiry window ended on ${date(l.end)}. Chrome marked the log rejected on ${date(l.time)}. That timing fits routine end of life.`
        : `Chrome marked the log rejected on ${date(l.time)}, ahead of its scheduled expiry cutoff on ${date(l.end)}. The scheduled end of the window does not explain this change.`;
  }
  return `<details class="rejection">
    <summary>Why was this log rejected?</summary>
    <p>${timing}</p>
    <p>The directory gives no specific reason for this log. Rejection alone does not establish a policy violation.</p>
    <details><summary>When Chrome uses “Rejected”</summary>
    <p><strong>End of life.</strong> An established log can reach this state when its certificate expiry window closes or all certificates it holds have expired.</p>
    <p><strong>During application.</strong> An operator can withdraw a pending log. Chrome can also reject one for serious or sustained failures to meet its policy or the API specification during initial review.</p>
    <a href="https://googlechrome.github.io/CertificateTransparency/log_states.html#rejected" target="_blank" rel="noreferrer">Chrome’s log lifecycle ↗</a>
    </details>
  </details>`;
}
function select(l) {
  $("rows")
    .querySelectorAll("button.row")
    .forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.name === l?.raw.name),
    );
  // Rebuilding a directory view must not tear down the active reader.
  if (l && l === selectedLog) return;
  cancelEntryRead();
  selectedLog = l;
  pathFor(l);
  const panel = $("detail");
  $("look").disabled = $("actions").disabled = !l;
  $("numbers").innerHTML = "";
  $("pageCount").textContent = "";
  $("indexNote").textContent = "";
  for (const id of ["earlier", "later", "read", "index", "loadPage"])
    $(id).disabled = !l;
  if (!l) {
    $("seek").hidden = true;
    $("entryFilter").disabled = true;
    $("index").value = "";
    $("entryFilter").value = "";
    $("indexNote").textContent = "No log selected.";
    panel.textContent = "Select a log to inspect its evidence.";
    return;
  }
  $("entryFilter").disabled = false;
  chosen = l.raw.name;
  const tree = l.info.final_tree_head,
    m = l.raw.mmd;
  const previous = refreshed
    ? flatten(ctSnapshot).find((old) => old.raw.log_id === l.raw.log_id)
    : null;
  const change = refreshed
    ? !previous
      ? "New since the bundled snapshot."
      : previous.state !== l.state
        ? "Previously " +
          labels[previous.state] +
          " on " +
          date(ctSnapshot.log_list_timestamp) +
          "."
        : "Same state as the bundled snapshot."
    : "";
  const field = (k, v) => "<dt>" + k + "</dt><dd>" + esc(v) + "</dd>";
  panel.innerHTML = `<div class="inspectorbar"><button id="back">‹ Logs</button></div>
 <div class="preview"><img src="ct-mark.svg" alt="" width="44" height="44"><div><h2>${esc(l.raw.description)}</h2><div class="logStatus">${badge(l)} <span>${l.kind}</span></div></div></div>
 ${rejectionContext(l)}
 <dl class="properties logFacts">${field("Expiry dates", l.start ? date(l.start) + " – " + date(Date.parse(l.end) - 1) : "Unspecified")}
 ${tree ? field("Final entries", tree.tree_size.toLocaleString("en-US")) : ""}</dl>
 <section id="browse">
 <div class="entryTitle"><h3>Selected entry</h3><div class="jump"><button id="prev" aria-label="Newer entry" title="Newer entry">${ctGlyph("prev", 16)}</button><button id="next" aria-label="Older entry" title="Older entry">${ctGlyph("next", 16)}</button></div></div>
 <div role="status" id="entry"></div>
 <details id="entryTools"><summary>Import and request details</summary>
 <p id="help"></p>
 <div class="entryActions"><a id="rawEntry" target="_blank" rel="noreferrer">Raw response ↗</a><button id="importEntry">Open file…</button><input type="file" id="entryFile" hidden></div>
 <p class="entryHint">Open a saved ${l.kind === "Static CT" ? "data tile containing this index" : "get-entries JSON response starting at this index"}. ${hosted ? "Opening a file uploads it to ct-explorer.app for decoding. Only upload public CT data." : "CT Explorer decodes it locally."}</p>
 <p id="requestTrace" dir="ltr"></p></details></section>
 <details class="policy"><summary>Policy and timing</summary>
 <p>${notes[l.state]} ${change}</p>
 <dl>${field("Operator", l.op)}${l.time ? field("State since", date(l.time)) : ""}${field("Expiry window (UTC)", l.start ? l.start + " to " + l.end + " (exclusive)" : "No interval listed")}
 ${field("Merge delay limit", m % 3600 === 0 ? m / 3600 + " hours" : m + " seconds")}</dl>
 <p>The log promises to include accepted entries within this delay.</p></details>
 <details><summary>Identity and endpoints</summary>
 <dl>${tree ? field("Final root · SHA-256", tree.sha256_root_hash) : ""}${field("Log ID", l.raw.log_id)}${field("Read endpoint", l.raw.monitoring_url || l.raw.url)}${l.raw.submission_url ? field("Submission endpoint", l.raw.submission_url) : ""}${field("Public key", l.raw.key)}</dl></details>
 <details><summary>Directory record</summary>
 <a href="${source}" rel="noreferrer" target="_blank">Chrome directory ↗</a><pre>${esc(JSON.stringify(l.raw, null, 2))}</pre></details>
 <details><summary>Tree head and checkpoint</summary>
 <button id="head">Fetch ${l.kind === "Static CT" ? "checkpoint" : "signed tree head"}</button>
 <div id="result" role="status"></div></details>`;
  panel.scrollTop = 0;
  const head = $("head"),
    out = $("result");
  if (bundled.get(chosen) !== l.raw.log_id) {
    head.disabled = true;
    out.textContent = "This log is outside the bundled directory.";
  }
  $("back").onclick = () => {
    $("rows").querySelector("[aria-pressed=true]")?.focus();
    document.querySelector(".layout").scrollIntoView();
  };
  $("importEntry").onclick = () => $("entryFile").click();
  const reader = setupEntries(l, tree, field);
  setupEntryPane(tree, reader);
  $("numbers").inspect = (record, proof) => reader.inspect(record, proof);
  if (!$("loadPage").disabled && tree?.tree_size !== 0) reader.queueLatest();
  head.onclick = async () => {
    head.disabled = true;
    out.textContent = "Contacting the selected log…";
    try {
      const res = await ctFetch(
        "/ct-api/head/" + encodeURIComponent(l.raw.name),
        { cache: "no-store" },
      );
      if (!res.ok) throw Error();
      const raw = await res.text();
      const [origin, size, root] = raw.split("\n");
      const sth = l.raw.monitoring_url
        ? { tree_size: Number(size), sha256_root_hash: root }
        : JSON.parse(raw);
      if (
        !Number.isSafeInteger(sth.tree_size) ||
        sth.tree_size < 0 ||
        atob(sth.sha256_root_hash).length !== 32 ||
        !origin
      )
        throw Error();
      reader.updateHead(sth);
      const same =
        tree &&
        tree.tree_size === sth.tree_size &&
        tree.sha256_root_hash === sth.sha256_root_hash;
      out.innerHTML =
        "<b>" +
        sth.tree_size.toLocaleString("en-US") +
        " entries</b> · " +
        new Date().toISOString() +
        "<p>" +
        (tree
          ? same
            ? "Size and root match the directory. "
            : "Size or root differs from the directory. "
          : "") +
        "Signature unchecked.</p><details><summary>Raw response</summary><pre>" +
        esc(raw) +
        "</pre></details>";
    } catch (error) {
      out.textContent =
        error instanceof VerificationRequired
          ? error.message
          : "Could not retrieve a tree head. Check connectivity or try another log.";
    } finally {
      head.disabled = false;
    }
  };
}
for (const [id, cls] of [
  ["sideToggle", "hide-side"],
  ["infoToggle", "hide-info"],
]) {
  $(id).onclick = () => {
    const hidden = $("explorer").classList.toggle(cls);
    $(id).setAttribute("aria-expanded", String(!hidden));
  };
}
$("rows").addEventListener("keydown", (e) => {
  if (activityView && e.key === "Enter" && e.target.matches(".row")) {
    e.preventDefault();
    return ctMeasures.openActivity(e.target);
  }
  if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
  const rows = visibleLogRows();
  const i = rows.indexOf(e.target);
  if (i < 0) return;
  e.preventDefault();
  const row = rows[i + (e.key === "ArrowDown" ? 1 : -1)];
  if (row) {
    select(logs.find((l) => l.raw.name === row.dataset.name));
    row.focus();
  }
});
$("rows").addEventListener("click", (e) => {
  const b = e.target.closest(".row");
  if (!b) return;
  if (activityView && e.target.closest(".activityValues"))
    return ctMeasures.openActivity(b, e.target.closest("[data-slot]")?.dataset.slot);
  select(logs.find((l) => l.raw.name === b.dataset.name));
});
for (const id of ["query", "state", "kind"])
  $(id).oninput = () => {
    familyScope = "";
    render();
  };
$("sectionChoice").onchange = () => $($("sectionChoice").value).click();
let lastLogMode = "windows";
$("ctLogs").onclick = () => $(lastLogMode).click();
for (const id of ["events", "windows", "activity"]) {
  $(id).onclick = () => {
    familyScope = "";
    analyzing = false;
    if (id !== "activity") lastLogMode = id;
    activityView = id === "activity";
    events = id === "events";
    render();
    try {
      localStorage.setItem("ct.view", id);
    } catch {}
  };
}
for (const id of ["analytics", "issuers"]) {
  $(id).onclick = () => {
    familyScope = "";
    analyzing = true;
    issuerMode = id === "issuers";
    return render();
  };
}
$("refresh").onclick = async () => {
  $("refresh").disabled = true;
  $("notice").textContent = "Checking Chrome’s published directory…";
  try {
    const res = await ctFetch("/ct-api/list", {
      cache: "no-store",
      signal: AbortSignal.timeout(13000),
    });
    if (!res.ok) throw Error();
    const next = await res.json(),
      records = flatten(next);
    if (
      !records.length ||
      !next.is_all_logs ||
      !Date.parse(next.log_list_timestamp) ||
      records.some((l) => !l.raw.description || !l.raw.log_id)
    )
      throw Error();
    if (
      Date.parse(next.log_list_timestamp) < Date.parse(data.log_list_timestamp)
    )
      throw Error();
    data = next;
    logs = records;
    refreshed = true;
    render();
    $("notice").textContent =
      "Checked " +
      new Date().toLocaleTimeString() +
      ". Directory published " +
      data.log_list_timestamp +
      ".";
  } catch (error) {
    $("notice").textContent =
      error instanceof VerificationRequired
        ? error.message
        : "Refresh failed or source was older. Keeping the displayed directory.";
  } finally {
    $("refresh").disabled = false;
  }
};
