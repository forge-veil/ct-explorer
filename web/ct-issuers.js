"use strict";

// Keep submitted CT paths separate from verified website chains.
function addIssuerRows(groups, rows, paths) {
  for (const row of rows) {
    if (!row.Issuer) continue;
    let group = groups.get(row.Issuer);
    if (!group) {
      const name = row.Issuer.match(/(?:^|,)CN=((?:\\.|[^,])*)/)?.[1]?.replace(/\\(.)/g, "$1");
      group = { name: name || row.Issuer, dn: row.Issuer, leaves: new Map(), count: 0 };
      groups.set(row.Issuer, group);
    }
    const id = row.IssuanceHash || row.Fingerprint || row.log + ":" + row.Index;
    let leaf = group.leaves.get(id);
    if (!leaf) {
      const { Names, From, Until, Serial, PublicKeyAlgorithm, Curve } = row;
      leaf = { id, row: { Names, From, Until, Serial, PublicKeyAlgorithm, Curve },
        name: Names?.[0] || row.Subject || "Unnamed entry", positions: [] };
      group.leaves.set(id, leaf);
    }
    const position = { log: row.log, Index: row.Index, Kind: row.Kind };
    leaf.positions.push(position);
    // A single issuance can have different submitted paths in different logs.
    const chain = row.IssuerPath || [];
    const pathKey = JSON.stringify([row.Issuer, ...chain.map(c => c.Fingerprint)]);
    let path = paths.get(pathKey);
    if (!path) {
      path = { ...group, chain, leaves: new Map(), count: 0 };
      paths.set(pathKey, path);
    }
    if ((chain[0]?.PublicKey && !path.chain[0]?.PublicKey) ||
        (chain[0]?.Name && !path.chain[0]?.Name)) path.chain = chain;
    if (!path.leaves.has(id)) path.leaves.set(id, { ...leaf, positions: [] });
    path.leaves.get(id).positions.push(position);
    path.count++;
    group.count++;
  }
}

// Static tiles carry only SHA-256 references. Resolve labels from exact
// certificate matches in the filtered RFC 6962 entries.
function resolveIssuerPaths(paths) {
  const known = new Map();
  for (const { chain } of paths.values())
    for (const ca of chain) {
      if (ca.PublicKey || ((ca.Name || ca.Root) && !known.has(ca.Fingerprint))) known.set(ca.Fingerprint, ca);
    }
  for (const path of paths.values())
    path.chain = path.chain.map(ca => known.get(ca.Fingerprint) || ca).reverse();
  return [...paths.values()].sort((a,b) => b.count - a.count || a.dn.localeCompare(b.dn));
}

// Count distinct issuances across paths, but retain every matching log position.
// A CA can both issue directly and have subordinate CAs in the same tree.
function indexedIssuerTree(paths, matchesPath, matchesLeaf) {
  const parents = new Map(), unresolved = new Map(), branches = [];
  for (const path of paths) {
    const all = matchesPath(path);
    const leaves = all ? path.leaves : [...path.leaves.values()].filter(matchesLeaf);
    if (!(leaves.size || leaves.length)) continue;
    let level = path.chain.length ? parents : unresolved;
    let key = path.chain.length ? "ct" : "dn";
    let branch;
    for (const ca of path.chain.length ? path.chain : [null]) {
      key += "/" + (ca ? ca.Fingerprint : path.dn);
      branch = level.get(key);
      if (!branch) {
        branch = { key, ca, children: new Map(), direct: [], ids: new Set(), logs: new Map(), entries: 0 };
        level.set(key, branch);
        branches.push(branch);
      }
      for (const leaf of leaves.values()) {
        branch.ids.add(leaf.id);
        branch.entries += leaf.positions.length;
        for (const { log } of leaf.positions)
          branch.logs.set(log, (branch.logs.get(log) || 0) + 1);
      }
      level = branch.children;
    }
    branch.name = path.name;
    branch.dn = path.dn;
    branch.leafMatch ||= !all;
    for (const leaf of leaves.values()) branch.direct.push(leaf);
  }
  for (const branch of branches) {
    branch.total = branch.ids.size;
    delete branch.ids;
  }
  return { parents, unresolved, branches };
}

function issuerPaths(sites) {
  const roots = new Map();
  for (const site of sites) {
    let branch = roots;
    for (const cert of site.path) {
      if (!branch.has(cert.Fingerprint))
        branch.set(cert.Fingerprint, { cert, children: new Map(), sites: [] });
      const node = branch.get(cert.Fingerprint);
      node.sites.push(site);
      branch = node.children;
    }
  }
  return roots;
}

globalThis.issuerView = (() => {
  const list = $("issuerOutline"), info = $("issuerInfo"), filter = $("issuerFilter");
  const sites = new Map(), expanded = new Set(), collapsed = new Set(), limits = new Map();
  const source = $("issuerSource"), calendar = $("issuerCalendar"), period = $("issuerPeriod");
  let cachedTree, archiveRequest, sampleDays, cachedDay, archiveStatus = "";
  let start = hosted ? "recent" : "local", end = "";
  const isDateValue = value => /^\d{4}-\d\d-\d\d$/.test(value);
  const selectedDays = (from, to) => (sampleDays || []).filter(day =>
    day >= from && day <= (to || from));
  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
  function selectionLabel(from, to) {
    if (from === "local") return "Local index only";
    if (from === "recent") return "Local + latest day";
    return to ? dateFormat.formatRange(Date.parse(from), Date.parse(to)) : dateFormat.format(Date.parse(from));
  }
  function dateControls() {
    const days = sampleDays || [];
    const index = days.indexOf(start);
    $("issuerOlder").disabled = !days.length || index === days.length - 1;
    $("issuerNewer").disabled = index <= 0;
    $("issuerSelection").textContent = selectionLabel(start, end);
    $("issuerRecent").hidden = !hosted;
  }
  function setDays(days) {
    sampleDays = days;
    dateControls();
    if (calendar.matches?.(":popover-open")) renderMonth();
  }
  function commitDates(from, to = "") {
    start = from;
    end = to;
    flatLimit = 60;
    browser.scrollTop = 0;
    dateControls();
    if (scope) return open([...scope.values()]);
  }
  function step(delta) {
    const next = sampleDays?.[sampleDays.indexOf(start) + delta];
    if (next) return commitDates(next);
  }
  $("issuerOlder").onclick = () => step(1);
  $("issuerNewer").onclick = () => step(-1);

  // Keep edits separate from the active view until Apply. Only dates in the
  // catalog are selectable, including when a range spans a gap.
  let draftStart, draftEnd, month, anchor;
  const months = () => [...new Set((sampleDays || []).map(day => day.slice(0, 7)))];
  function renderMonth(focusedDay) {
    const available = months();
    if (!available.includes(month)) month = available[0];
    $("issuerMonthPanel").hidden = !month;
    $("issuerLocal").setAttribute("aria-pressed", String(draftStart === "local"));
    $("issuerRecent").setAttribute("aria-pressed", String(draftStart === "recent"));
    const dated = isDateValue(draftStart);
    const n = dated ? selectedDays(draftStart, draftEnd).length : 0;
    $("issuerApply").disabled = dated && !n;
    $("issuerPreview").textContent = !month ? "No dated entries available." :
      !dated ? "Select one UTC day or both ends of a range." :
      !n ? "These dates are unavailable. Choose another day." :
      selectionLabel(draftStart, draftEnd) + " UTC · " +
        (anchor ? "Choose an end date or apply." : count(n, "available day"));
    if (!month) return;
    const i = available.indexOf(month);
    $("issuerPrevMonth").disabled = i === available.length - 1;
    $("issuerNextMonth").disabled = i === 0;
    const first = new Date(month + "-01T00:00:00Z");
    $("issuerMonth").textContent = first.toLocaleDateString("en-GB", {
      timeZone: "UTC", month: "long", year: "numeric",
    });
    const cells = Array((first.getUTCDay() + 6) % 7).fill("<span></span>");
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const days = new Set(sampleDays);
    const tabDay = [focusedDay || "", draftEnd, draftStart, ...sampleDays].find(day => day.startsWith(month) && days.has(day));
    for (let d = 1; d <= last; d++) {
      const day = month + "-" + String(d).padStart(2, "0");
      const edge = day === draftStart || day === draftEnd;
      const inside = day > draftStart && day < draftEnd;
      const style = edge ? "endpoint" : inside && days.has(day) ? "within" : "";
      cells.push(`<button data-day="${day}" tabindex="${day === tabDay ? 0 : -1}" class="${style}" aria-label="${dateFormat.format(Date.parse(day))}" aria-pressed="${!!style}" ${days.has(day) ? "" : "disabled"}>${d}</button>`);
    }
    $("issuerDays").innerHTML = cells.join("");
  }
  calendar.onbeforetoggle = event => {
    if (event.newState !== "open") return;
    draftStart = start;
    draftEnd = end;
    anchor = null;
    month = start.slice(0, 7);
    renderMonth();
  };
  function placeCalendar() {
    if (!calendar.matches(":popover-open")) return;
    const rect = source.getBoundingClientRect();
    calendar.style.left = Math.max(8, Math.min(rect.left, innerWidth - calendar.offsetWidth - 8)) + "px";
    calendar.style.top = Math.max(8, Math.min(rect.bottom + 6, innerHeight - calendar.offsetHeight - 8)) + "px";
  }
  calendar.ontoggle = placeCalendar;
  globalThis.addEventListener?.("resize", placeCalendar);
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(placeCalendar).observe(calendar);
  function moveMonth(delta) {
    const list = months();
    month = list[list.indexOf(month) + delta];
    renderMonth();
  }
  $("issuerPrevMonth").onclick = () => moveMonth(1);
  $("issuerNextMonth").onclick = () => moveMonth(-1);
  $("issuerDays").onkeydown = event => {
    const delta = { ArrowLeft: 1, ArrowRight: -1, ArrowUp: 7, ArrowDown: -7 }[event.key];
    if (!delta) return;
    event.preventDefault();
    const current = event.target.dataset.day;
    const target = Date.parse(current) - delta * 86400000;
    const next = delta > 0 ? sampleDays.find(day => Date.parse(day) <= target)
      : sampleDays.findLast(day => Date.parse(day) >= target);
    if (!next) return;
    month = next.slice(0, 7);
    renderMonth(next);
    $("issuerDays").querySelector(`[data-day="${next}"]`)?.focus();
  };
  $("issuerDays").onclick = event => {
    const day = event.target.dataset.day;
    if (!day || !sampleDays?.includes(day)) return;
    if (anchor) {
      [draftStart, draftEnd] = [anchor, day].sort();
      if (draftStart === draftEnd) draftEnd = "";
      anchor = null;
    } else {
      anchor = draftStart = day;
      draftEnd = "";
    }
    renderMonth(day);
    $("issuerDays").querySelector(`[data-day="${day}"]`)?.focus();
  };
  for (const [id, value] of [["issuerLocal", "local"], ["issuerRecent", "recent"]]) {
    $(id).onclick = () => {
      draftStart = value;
      draftEnd = "";
      anchor = null;
      renderMonth();
    };
  }
  $("issuerApply").onclick = () => {
    calendar.hidePopover();
    source.focus();
    return commitDates(draftStart, draftEnd);
  };

  async function readArchive(url, signal) {
    const response = await ctFetch(url, { signal, cache: "no-store" });
    if (!response.ok) throw Error("Archive unavailable");
    return response.json();
  }
  async function archiveRows(day, signal) {
    if (cachedDay?.day === day) return cachedDay;
    cachedDay = null;
    let offset = 0, partial = false;
    const rows = [];
    do {
      $("issuerStatus").textContent = "Reading " + day + " UTC · " + count(rows.length, "sample") + "…";
      const page = await readArchive("/ct-api/issuers?day=" + day + "&offset=" + offset, signal);
      if (signal.aborted) return;
      for (const row of page.rows) rows.push(row);
      partial ||= !!page.missing;
      offset = page.next;
    } while (offset != null);
    const result = { day, rows, partial };
    if (!partial) cachedDay = result;
    return result;
  }
  let scope, indexedPaths = [], groups = [], generation = 0, timer, selected, actions = [], total = 0, missing = 0, failed = false;
  let flat = false, sorted, flatLimit = 60, hierarchySelection, cancelWebsite;
  const browser = $("issuerBrowser");
  function switchView(certificates) {
    if (certificates === flat) return;
    if (certificates) hierarchySelection = selected;
    else selected = hierarchySelection;
    flat = certificates;
    $("issuerHierarchy").setAttribute("aria-pressed", String(!flat));
    $("issuerCertificates").setAttribute("aria-pressed", String(flat));
    $("issuerTitle").textContent = flat ? "Indexed certificates" : "Issuer hierarchy";
    $("issuerWebsiteForm").hidden = flat;
    $("issuerExpansion").hidden = flat;
    if (flat) cancelWebsite();
    browser.scrollTop = 0;
    draw();
    list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }
  $("issuerHierarchy").onclick = () => switchView(false);
  $("issuerCertificates").onclick = () => switchView(true);
  $("issuerExpand").onclick = () => draw(false, "expand");
  $("issuerCollapse").onclick = () => {
    expanded.clear();
    browser.scrollTop = 0;
    draw(false, "collapse");
  };
  const count = (n, noun) => n.toLocaleString("en-US") + " " + noun + (n === 1 ? "" : "s");
  const action = fn => 'data-issuer-action="' + (actions.push(fn) - 1) + '"';
  const field = (key, value) => value ? `<dt>${key}</dt><dd>${esc(value)}</dd>` : "";
  const heading = (name, subtitle) => `<div class="certificateName">${ctGlyph("cert", 34)}
    <div><strong>${esc(name)}</strong><p>${esc(subtitle)}</p></div></div>`;
  // Share Locate’s transport and browser check, keeping its wizard state intact.
  function bindWebsite(websiteChain) {
    const input = $("issuerHost"), progress = $("issuerProgress"), clearance = $("issuerClearance");
    const cancel = $("cancelIssuerSite");
    let request;
    function busy(active) {
      $("submitIssuerSite").hidden = input.readOnly = active;
      cancel.hidden = !active;
    }
    cancelWebsite = () => {
      request?.abort();
      request = null;
      progress.textContent = "";
      clearance.hidden = true;
      busy(false);
    };
    cancel.onclick = () => {
      cancelWebsite();
      input.focus();
    };
    input.oninput = () => {
      progress.textContent = "";
      clearance.hidden = true;
    };
    $("issuerWebsiteForm").onsubmit = async event => {
      event.preventDefault();
      if (request || !scope || flat) return;
      const controller = request = new AbortController();
      const current = () => request === controller;
      busy(true);
      clearance.hidden = true;
      progress.textContent = "";
      const trace = {
        clearance,
        lookupId: hosted ? crypto.randomUUID() : null,
        measure(title, target, read) {
          return read({ calls: [] });
        },
        refresh() {},
      };
      try {
        const site = await websiteChain(controller.signal, trace, input, progress, $("issuerChallenge"));
        if (!current()) return;
        if (!remember(site)) throw Error("No complete verified chain was returned for this website.");
        input.value = progress.textContent = "";
        const leaf = list.querySelector('[aria-current="true"]');
        leaf?.focus({ preventScroll: true });
        leaf?.scrollIntoView({ block: "nearest" });
      } catch (error) {
        if (current()) {
          progress.textContent = error.message;
          input.focus();
        }
      } finally {
        if (request === controller) {
          request = null;
          busy(false);
        }
      }
    };
  }

  function remember(site) {
    if (!site.Certificates?.length || !site.TrustAnchor) return;
    const path = [{ ...site.TrustAnchor, trustAnchor: true }, ...site.Certificates.slice().reverse()];
    if (path.some(c => !c.Fingerprint || !c.Subject || !c.Issuer)) return;
    const key = site.Host + ":" + path.map(c => c.Fingerprint).join("/");
    sites.delete(key);
    sites.set(key, { host: site.Host, at: site.Retrieved, path });
    if (sites.size > 64) sites.delete(sites.keys().next().value);
    const leaf = "tls/" + path.map(c => c.Fingerprint).join("/");
    for (let parent = leaf.slice(0, leaf.lastIndexOf("/")); parent.includes("/"); parent = parent.slice(0, parent.lastIndexOf("/")))
      expanded.add(parent);
    switchView(false);
    selected = leaf + "/" + site.Host;
    filter.value = "";
    browser.scrollTop = 0;
    if (scope) draw();
    return leaf;
  }
  function removeHost(host) {
    for (const [key, site] of sites) if (site.host === host) sites.delete(key);
    // Prune only orphaned branches. Keep collapsed shared branches collapsed.
    const retained = new Set();
    for (const site of sites.values()) {
      let parent = "tls";
      for (const cert of site.path.slice(0, -1)) {
        parent += "/" + cert.Fingerprint;
        retained.add(parent);
      }
    }
    for (const key of expanded) if (key.startsWith("tls/") && !retained.has(key)) expanded.delete(key);
    draw();
    if ($("issuerHost").readOnly) return;
    $("issuerProgress").textContent = "Website removed from Issuers.";
    $("issuerHost").focus({ preventScroll: true });
  }
  function clear() {
    cancelWebsite?.();
    $("issuerHost").value = "";
    sites.clear();
    selected = hierarchySelection = null;
    flatLimit = 60;
    expanded.clear();
    collapsed.clear();
    limits.clear();
    filter.value = "";
  }
  function close() {
    if (!scope) return;
    cancelWebsite?.();
    generation++;
    archiveRequest?.abort();
    calendar.hidePopover();
    cachedDay = sampleDays = null;
    clearTimeout(timer);
    timer = scope = null;
    cachedTree = null;
    indexedPaths = groups = [];
    sorted = null;
    actions = [];
    list.innerHTML = info.innerHTML = "";
  }
  function changed(cleared) {
    if (!scope || (hosted && isDateValue(start) && !cleared)) return;
    if (cleared) return open([...scope.values()]);
    if (!timer) timer = setTimeout(() => {
      timer = null;
      if (scope) open([...scope.values()], true);
    }, 1500);
  }
  async function open(visible, keep = false) {
    const token = ++generation;
    clearTimeout(timer);
    timer = null;
    archiveRequest?.abort();
    archiveRequest = new AbortController();
    const { signal } = archiveRequest;
    $("issuerDateLabel").textContent = hosted ? "Sample dates · UTC" : "Logged dates · UTC";
    dateControls();
    const dated = isDateValue(start);
    const local = !hosted || !dated;
    const localDays = new Set();
    const startDay = start, endDay = end || startDay;
    const interval = startDay === endDay ? startDay : startDay + " to " + endDay;
    let summary = dated ? (hosted ? "Server samples · " : "Local entries · ") + interval + " UTC"
      : "Local index · All logged dates";
    period.textContent = "Loading timeframe…";
    scope = new Map(visible.map(l => [l.raw.log_id, l]));
    const byName = new Map(), paths = new Map(), positions = new Set();
    let earliest = Infinity, latest = -Infinity;
    if (!keep) {
      total = missing = 0;
      archiveStatus = "";
      failed = false;
      list.innerHTML = info.innerHTML = "";
      cachedTree = null;
      indexedPaths = groups = [];
      sorted = null;
      $("issuerRange").textContent = "";
      $("issuerStatus").textContent = "Reading indexed certificates…";
    }
    function collect(batch) {
      const rows = [];
      for (const row of batch) {
        if (!scope.has(row.log)) continue;
        const time = Date.parse(row.Timestamp);
        if (!hosted) {
          const day = Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : "";
          if (day) localDays.add(day);
          if (dated && (day < startDay || day > endDay)) continue;
        }
        const key = row.log + ":" + row.Index;
        if (positions.has(key)) continue;
        positions.add(key);
        rows.push(row);
        if (time < earliest) earliest = time;
        if (time > latest) latest = time;
      }
      addIssuerRows(byName, rows, paths);
    }
    let unavailable = false, status = "";
    if (local && scope.size) {
      try {
        for await (const batch of ctIndex.batches()) {
          if (token !== generation) return;
          collect(batch);
        }
      } catch {
        unavailable = true;
      }
    }
    if (token !== generation) return;
    if (!hosted) setDays([...localDays].sort().reverse());
    else {
      const loaded = [];
      try {
        if (!sampleDays) {
          const days = await readArchive("/ct-api/index?days", signal);
          if (token !== generation) return;
          setDays(days);
        }
        const days = dated ? selectedDays(start, end) : start === "local" ? [] : sampleDays.slice(0, 1);
        if (start === "local") summary = "Local index · All logged dates";
        else if (!days.length) summary = local ? "Local index · No server samples" : "No samples for this timeframe";
        else if (local) summary = "All local dates + " + days[0] + " UTC samples";
        else if (days.length > 1) summary += " · " + count(days.length, "sample day");
        if (scope.size) for (const day of days) {
          period.textContent = summary + " · Loading " + (loaded.length + 1) + " of " + days.length;
          const samples = await archiveRows(day, signal);
          if (token !== generation) return;
          collect(samples.rows);
          if (samples.partial) status = "Partial read";
          loaded.push(day);
        }
      } catch {
        status = "History unavailable";
        summary = local ? "Local index only · History unavailable" :
          loaded.length ? "Incomplete range · " + (loaded.length > 1 ? loaded.at(-1) + " to " : "") +
            loaded[0] + " UTC · " + count(loaded.length, "sample day") : "No historical data loaded";
      }
    }
    if (token !== generation) return;
    if (unavailable) summary = hosted && start === "recent" && sampleDays?.length && !status
      ? "Server samples only · " + sampleDays[0] + " UTC" : "Local index unavailable";
    period.textContent = summary + (status === "Partial read" ? " · Some samples unavailable" : "");
    archiveStatus = status;
    failed = unavailable;
    total = positions.size;
    const range = $("issuerRange");
    if (Number.isFinite(earliest)) {
      const format = new Intl.DateTimeFormat("en-GB", {
        timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      });
      range.textContent = "Logged " + format.formatRange(earliest, latest) + " UTC";
      range.title = "Earliest and latest log timestamps in the filtered index. Coverage may have gaps.";
    } else {
      range.textContent = total ? "Log times unavailable" : "No entries in the selected logs";
      range.title = "";
    }
    sorted = null;
    cachedTree = null;
    indexedPaths = resolveIssuerPaths(paths);
    groups = [...byName.values()].sort((a, b) => b.count - a.count || a.dn.localeCompare(b.dn));
    missing = total - groups.reduce((sum, group) => sum + group.count, 0);
    draw();
  }

  function draw(searching = false, bulk) {
    if (!scope) return;
    const term = filter.value.trim().toLowerCase();
    const matches = text => text?.toLowerCase().includes(term);
    const keyLabel = value => value?.replace(" · ", " ").replace(/ bits$/, "");
    const position = browser.scrollTop;
    const nodes = [];
    let canExpand = false, canCollapse = false;
    actions = [];
    function chainEvidence(ca) {
      return `${ca.PublicKey ? `<dl>${field("Public key", ca.PublicKey)}</dl>` : ""}<p>Submitted to a CT log. Browser trust and the chain of signatures have not been checked.</p>
        <details><summary>Certificate SHA-256</summary><code>${esc(ca.Fingerprint)}</code></details>`;
    }
    function removeButton(host) {
      const label = `Remove ${esc(host)} from this tab`;
      return `<button class="removeSite" ${action(() => removeHost(host))} aria-label="${label}" title="${label}">${ctGlyph("minus-circle", 18)}</button>`;
    }
    function node(key, label, subtitle, branch, detail, children, { issuer, host, defaultOpen, publicKey, total } = {}) {
      if (branch && bulk === "expand") {
        if (defaultOpen) collapsed.delete(key);
        else expanded.add(key);
      }
      const open = branch && (defaultOpen ? !collapsed.has(key) : expanded.has(key));
      if (open) canCollapse = true;
      else if (branch) canExpand = true;
      const item = { key, detail };
      nodes.push(item);
      const pick = () => {
        if (branch) {
          if (defaultOpen) { if (open) collapsed.add(key); else collapsed.delete(key); }
          else if (open) expanded.delete(key);
          else expanded.add(key);
        }
        selected = key;
        draw();
        list.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
      };
      item.index = actions.length;
      const badge = publicKey ? `<span class="issuerKey" title="Public key · ${esc(publicKey)}">${esc(keyLabel(publicKey))}</span>` : "";
      const metric = total == null ? "" :
        `<span class="issuerTotal" aria-label="${count(total, "issuance")}">${total.toLocaleString("en-US")}</span>`;
      return `<li><button ${action(pick)} ${branch ? 'aria-expanded="' + open + '"' : ""}>
        <span>${branch ? ctGlyph("next", 13) : ""}</span>${ctGlyph(branch ? "folder" : "cert", 18)}
        <span class="issuerText" title="${esc(label)}">${esc(label)}${issuer ? "<small>" + esc(issuer) + "</small>" : ""}</span>${badge}${host ? "" : `<small>${esc(subtitle)}${metric}</small>`}</button>
        ${host ? `${removeButton(host)}<small>${esc(subtitle)}</small>` : ""}
        ${open ? "<ul>" + children() + "</ul>" : ""}</li>`;
    }
    function paths(branch, parent) {
      return [...branch.values()].map(({ cert, children, sites }) => {
        const key = parent + "/" + cert.Fingerprint;
        const title = cert.trustAnchor ? (cert.Root ? "Root" : "Parent CA") : children.size ? "Intermediate" : "Leaf";
        const hosts = [...new Map(sites.map(s => [s.host, s])).values()];
        const siteRow = s => `<div class="issuerSite"><span>${esc(s.host)}<small>Verified ${esc(date(s.at))}</small></span>
          ${removeButton(s.host)}</div>`;
        const certificate = () => certificateMarkup(cert, "website", 0);
        // Show only the selected hostname above a shared leaf certificate.
        if (!children.size) return hosts.map(site =>
          node(key + "/" + site.host, site.host, title, false, () => siteRow(site) + certificate(), null, { host: site.host })).join("");
        const detail = () => certificate() +
          `<h3>Websites in this tab · ${hosts.length}</h3>${hosts.map(siteRow).join("")}`;
        return node(key, certificateLabel(cert), title, true, detail, () => paths(children, key), { publicKey: cert.PublicKey });
      }).join("");
    }
    function entry(leaf, parent, issuer, path = parent) {
      const r = leaf.row;
      return node(JSON.stringify([path, leaf.id]), leaf.name, date(r.From), false, () =>
        heading(leaf.name, count(leaf.positions.length, "indexed position")) +
        `<dl class="certOverview">${field("Issuer", parent)}${field("Valid from", date(r.From))}
          ${field("Valid until", date(r.Until))}${field("Public key", [r.PublicKeyAlgorithm, r.Curve].filter(Boolean).join(" "))}
          ${field("Serial", r.Serial)}</dl>
        <details><summary>DNS names · ${r.Names?.length || 0}</summary>${(r.Names || []).map(esc).join("<br>")}</details>
        <h3>Log entries</h3>` + leaf.positions.map(row => {
          const log = scope.get(row.log);
          return `<button class="issuerLink" ${action(() => visitLogEntry(log, row))}>
            <span>${esc(log.raw.description)}<small>${esc(row.Kind)} · #${row.Index.toLocaleString("en-US")}</small></span>
            ${ctGlyph("next", 14)}</button>`;
        }).join("") + "<p>Open a log entry for certificate sightings and inclusion proofs.</p>", null, { issuer });
    }
    function renderLevel(level, depth = 0) {
      return [...level.values()].map(g => {
        const { key, ca, children, direct, total, logs } = g;
        const role = ca?.Root ? "Root" : depth ? "Intermediate" : children.size ? "Parent CA" : "Issuer";
        const name = ca?.Name || g.name || "CA · " + ca.Fingerprint.slice(0, 12);
        const subtitle = ca ? role : "";
        const detail = () => heading(name, ca ? role + " · Submitted chain" : "Indexed issuer name") +
          (ca ? chainEvidence(ca) : "") +
          `<dl class="certOverview">${field("Issuances", total.toLocaleString("en-US"))}
            ${field("Entries", g.entries.toLocaleString("en-US"))}${field("Logs", String(logs.size))}</dl>
           ${children.size ? "<p>Includes all matching issuances below this CA. Each issuance counts once, even across multiple logs or paths.</p>" : ""}
           ${ca ? "" : "<p>A shared issuer name can represent different signing keys.</p>"}
           ${g.dn ? "<details><summary>Distinguished name</summary>" + esc(g.dn) + "</details>" : ""}
           <h3>Entries by log</h3>` +
          [...logs].sort((a, b) => b[1] - a[1]).map(([id, n]) =>
            `<div class="issuerStat"><span>${esc(scope.get(id).raw.description)}</span><b>${n.toLocaleString("en-US")}</b></div>`).join("");
        return node(key, name, subtitle, true, detail, () => {
          const limit = limits.get(key) || 40;
          const rows = direct.slice().sort((a,b) => (b.row.From || "").localeCompare(a.row.From || ""));
          return renderLevel(children, depth + 1) +
            rows.slice(0, limit).map(leaf => entry(leaf, g.dn, null, key)).join("") +
            (rows.length > limit ? `<li><button class="issuerMore" ${action(() => {
              limits.set(key, limit + 40);
              draw();
            })}>Show more issuances</button></li>` : "");
        }, { defaultOpen: !!children.size, publicKey: ca?.PublicKey, total });
      }).join("");
    }
    const matchesLeaf = leaf => matches(leaf.name) || leaf.row.Names?.some(matches);
    if (flat) {
      if (!sorted) {
        sorted = [];
        for (const group of groups)
          for (const leaf of group.leaves.values()) sorted.push({ group, leaf });
        sorted.sort((a, b) => (b.leaf.row.From || "").localeCompare(a.leaf.row.From || ""));
      }
      const rows = term ? sorted.filter(({ group, leaf }) => matches(group.dn) || matchesLeaf(leaf)) : sorted;
      const entries = rows.slice(0, flatLimit).map(({group, leaf}) => entry(leaf, group.dn, group.name)).join("");
      const more = rows.length > flatLimit ? `<li><button class="issuerMore" ${action(() => {
        flatLimit += 60;
        draw();
      })}>Show more certificates</button></li>` : "";
      list.innerHTML = `<h3>${count(rows.length, "issuance")} · Newest validity start first</h3>` +
        (entries ? `<ul>${entries}${more}</ul>` : "<p>No indexed certificates match these filters.</p>");
    } else {
      const chains = [...sites.values()].reverse().filter(site => !term || matches(site.host) ||
        site.path.some((c, i) => (i < site.path.length - 1 && matches(keyLabel(c.PublicKey))) || matches(c.Subject.CommonName) || matches(c.Subject.DistinguishedName) || c.DNS?.some(matches)));
      const tree = paths(issuerPaths(chains), "tls");
      if (cachedTree?.term !== term) {
        const matchesPath = g => !term || matches(g.dn) || g.chain.some(c =>
          matches(c.Name) || matches(keyLabel(c.PublicKey)) || matches(c.Fingerprint));
        cachedTree = { term, ...indexedIssuerTree(indexedPaths, matchesPath, matchesLeaf) };
      }
      for (const { key, children, leafMatch } of cachedTree.branches) {
        if (bulk === "collapse" && children.size) collapsed.add(key);
        if (searching && term) {
          collapsed.delete(key);
          if (leafMatch) expanded.add(key);
        }
      }
      const indexed = renderLevel(cachedTree.parents);
      const names = renderLevel(cachedTree.unresolved);
      const section = (title, rows) => rows ?
        `<h3>${title}<span>Issuances</span></h3><ul>${rows}</ul>` : "";
      list.innerHTML = `${tree ? "<ul>" + tree + "</ul>" :
        term && sites.size ? "<p>No matching chains</p>" : ""}
        ${section("Indexed certificate chains", indexed)}
        ${section("Indexed issuer names · Chain unavailable", names)}
        ${indexed || names ? "" : "<p>" + (term ? "No matching issuers" : "No issuer names in these logs yet.") + "</p>"}`;
    }
    $("issuerExpand").disabled = !canExpand;
    $("issuerCollapse").disabled = !canCollapse;
    const active = nodes.find(n => n.key === selected) || nodes[0];
    selected = active?.key;
    if (active) list.querySelector('[data-issuer-action="' + active.index + '"]')?.setAttribute("aria-current", "true");
    browser.scrollTop = position;
    info.innerHTML = active ? active.detail() : heading("No selection", term ? "Try a different issuer or DNS name." : "Enter a hostname to show its chain, or browse a log for indexed entries.");
    info.scrollTop = 0;
    $("issuerStatus").textContent = (archiveStatus ? archiveStatus + " · " : "") + (failed ? "Index unavailable · " : "") +
      count(groups.length, "issuer name") + " · " + total.toLocaleString("en-US") + (total === 1 ? " indexed entry" : " indexed entries") + " · Partial coverage" +
      (missing ? " · " + missing.toLocaleString("en-US") + " without issuer" : "");
  }
  $("issuerPanel").onclick = event => {
    const button = event.target.closest("[data-issuer-action]");
    if (button) return actions[button.dataset.issuerAction]?.();
  };
  filter.oninput = () => {
    browser.scrollTop = 0;
    flatLimit = 60;
    draw(true);
  };
  return { open, close, changed, remember, clear, bindWebsite };
})();
