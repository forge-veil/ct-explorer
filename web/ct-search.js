"use strict";

function certificateIndex() {
  const memory = new Map(),
    completed = new Set();
  const db = new Promise((resolve) => {
    // Keep the original database name so existing certificate indexes survive upgrades.
    const req = indexedDB.open("securitykit-ct", 4);
    req.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1)
        req.result.createObjectStore("entries", { keyPath: ["log", "Index"] });
      if (oldVersion < 2) req.result.createObjectStore("snapshots");
      const entries = req.transaction.objectStore("entries");
      if (oldVersion < 3) entries.createIndex("sampledAt", "sampledAt");
      entries.createIndex("Fingerprint", "Fingerprint");
      entries.createIndex("IssuanceHash", "IssuanceHash");
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = req.onblocked = () => resolve(null);
  }).catch(() => null);
  function write(conn, callback) {
    return new Promise((resolve, reject) => {
      const tx = conn.transaction(["entries", "snapshots"], "readwrite");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      callback(tx.objectStore("entries"), tx.objectStore("snapshots"));
    });
  }
  return {
    db,
    async save(log, records) {
      const conn = await db;
      const rows = records.map(({ DER, Leaf, ...metadata }) => ({
        ...metadata,
        log: log.raw.log_id,
      }));
      if (conn)
        await write(conn, (store) => rows.forEach((row) => store.put(row)));
      else for (const row of rows) memory.set(row.log + ":" + row.Index, row);
      analyticsView.changed();
      globalThis.scheduleSightingRefresh?.();
    },
    async sightings(record) {
      const conn = await db;
      const fields = ["Fingerprint", "IssuanceHash"].filter(key => record[key]);
      if (!conn)
        return Array.from(memory.values()).filter(row =>
          fields.some(key => row[key] === record[key]));
      const store = conn.transaction("entries").objectStore("entries");
      const matches = await Promise.all(fields.map(key => new Promise((resolve, reject) => {
        const request = store.index(key).getAll(record[key]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })));
      return matches.flat();
    },
    async synced() {
      const conn = await db;
      if (!conn) return new Set(completed);
      return new Promise((resolve, reject) => {
        const req = conn
          .transaction("snapshots")
          .objectStore("snapshots")
          .getAllKeys();
        req.onsuccess = () => resolve(new Set(req.result));
        req.onerror = () => reject(req.error);
      });
    },
    async prune(before) {
      const conn = await db;
      if (conn) {
        await write(conn, (entries, snapshots) => {
          snapshots.delete(IDBKeyRange.upperBound(String(before), true));
          const expired = entries.index("sampledAt").openKeyCursor(
            IDBKeyRange.upperBound(before, true),
          );
          expired.onsuccess = () => {
            const cursor = expired.result;
            if (!cursor) return;
            entries.delete(cursor.primaryKey);
            cursor.continue();
          };
        });
      } else {
        for (const [key, row] of memory)
          if (row.sampledAt < before) memory.delete(key);
        for (const id of completed)
          if (Number(id) < before) completed.delete(id);
      }
    },
    async importBatch(id, pages, known, signal) {
      const conn = await db;
      if (signal.aborted) return;
      const sampledAt = id ? Number(id) : Date.now();
      const rows = [];
      for (const page of pages) {
        if (!known.has(page.id)) continue;
        for (const { DER, Leaf, ...metadata } of page.rows)
          rows.push({ ...metadata, log: page.id, sampledAt });
      }
      // Manual scans and legacy rows have no sampling time. Keep them, and
      // keep the newest owner when several snapshots overlap.
      const replace = (old) => !old || old.sampledAt < sampledAt;
      if (conn) {
        // A failed import must not leave a checkpoint for a partial batch.
        await write(conn, (entries, snapshots) => {
          for (const row of rows) {
            const existing = entries.get([row.log, row.Index]);
            existing.onsuccess = () => {
              if (replace(existing.result)) entries.put(row);
            };
          }
          if (id) snapshots.put(true, id);
        });
      } else {
        for (const row of rows) {
          const key = row.log + ":" + row.Index;
          if (replace(memory.get(key))) memory.set(key, row);
        }
        if (id) completed.add(id);
      }
      analyticsView.changed();
      globalThis.scheduleSightingRefresh?.();
    },
    async clear() {
      const conn = await db;
      if (conn)
        await write(conn, (store, snapshots) => {
          store.clear();
          snapshots.clear();
        });
      completed.clear();
      memory.clear();
      globalThis.issuerView?.clear();
      analyticsView.changed(true);
      globalThis.scheduleSightingRefresh?.();
    },
    async *batches(log) {
      const conn = await db;
      if (!conn) {
        yield Array.from(memory.values()).filter((r) => !log || r.log === log);
        return;
      }
      let after;
      for (;;) {
        const range = log
          ? IDBKeyRange.bound(
              [log, after ?? 0],
              [log, Number.MAX_SAFE_INTEGER],
              after !== undefined,
            )
          : after && IDBKeyRange.lowerBound(after, true);
        const rows = await new Promise((resolve, reject) => {
          const req = conn
            .transaction("entries")
            .objectStore("entries")
            .getAll(range, 512);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        yield rows;
        if (rows.length < 512) return;
        const last = rows.at(-1);
        after = log ? last.Index : [last.log, last.Index];
      }
    },
  };
}

async function collectEntries(log, start, end, signal, save) {
  let cursor = start;
  while (cursor < end) {
    signal.throwIfAborted();
    const count = Math.min(end - cursor, 32, 256 - (cursor % 256));
    const rows = await requestEntries(
      log,
      cursor,
      count,
      null,
      undefined,
      signal,
    );
    signal.throwIfAborted();
    if (
      !rows.length ||
      rows.length > count ||
      rows.some((row, i) => row.Index !== cursor + i)
    )
      throw Error("Unexpected entry range");
    await save(rows);
    cursor += rows.length;
  }
}

// The server only publishes metadata for bundled logs. Reuse the same
// (log ID, index) key as manual scans so overlapping results appear once.
async function syncStartupIndex(index, notify, signal) {
  let after = 0,
    notified = 0;
  let pruned = false;
  const known = new Map(logs.map((l) => [l.raw.log_id, l]));
  while (!signal.aborted) {
    const response = await ctFetch("/ct-api/index?after=" + after, {
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw Error("Index unavailable. Try again later.");
    const state = await response.json();
    if (Array.isArray(state.snapshots)) {
      // Keep startup small. Dated searches run on the Worker.
      const id = state.snapshots[0];
      if (id) await index.prune(Number(state.snapshots.at(-1)));
      let changed = false;
      if (id && !(await index.synced()).has(id) && !signal.aborted) {
        const batch = await ctFetch("/ct-api/index?snapshot=" + encodeURIComponent(id), {
          cache: "no-store", signal,
        });
        if (!batch.ok) throw Error("Snapshot unavailable. Reload to retry.");
        const { pages } = await batch.json();
        await index.importBatch(id, pages, known, signal);
        changed = true;
      }
      if (!signal.aborted) notify(state, changed);
      return;
    }
    if (signal.aborted) return;
    if (!pruned) {
      await index.prune(Date.now() - 7 * 86400000);
      pruned = true;
    }
    if (state.pages?.length)
      await index.importBatch(null, state.pages, known, signal);
    if (signal.aborted) return;
    if (!state.more) {
      notify(state, state.next > notified);
      notified = state.next;
    }
    after = state.next;
    if (state.more) continue;
    if (!state.running) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

globalThis.ctIndex = certificateIndex();
(() => {
  const dialog = $("findCT"),
    input = $("findText"),
    found = $("found"),
    coverage = $("coverage");
  const fmt = (n) => n.toLocaleString("en-US");
  const pageSize = 40;
  let page = 0,
    generation = 0,
    timer,
    scan,
    hits = [],
    current,
    terms = [];
  const kind = $("resultType"),
    field = $("findField");
  const permitted = (l) => l && bundled.get(l.raw.name) === l.raw.log_id;
  const targets = () =>
    $("scanLogs").value === "current"
      ? [current].filter(permitted)
      : logs.filter(
          (l) =>
            permitted(l) &&
            ($("scanLogs").value === "all" || l.state === "usable"),
        );
  const fieldNames = {
    dns: "DNS name",
    issuer: "Issuer",
    subject: "Subject",
    type: "Type",
    serial: "Serial",
    fingerprint: "Fingerprint",
    leaf: "Leaf hash",
    logged: "Logged",
    expires: "Expires",
    algorithm: "Signature algorithm",
    curve: "Subject key curve",
    signingcurve: "Signing key curve",
    index: "Index",
    operator: "Operator",
    name: "Log",
    family: "Family",
    id: "Log ID",
    url: "Endpoint",
    state: "State",
    api: "API",
  };
  const examples = {
    dns: "example.com",
    issuer: '"Let’s Encrypt"',
    subject: "example.com",
    type: "precert",
    serial: "00ab12",
    fingerprint: "ab12cd34",
    leaf: "e3b0c442",
    logged: "2026-01",
    expires: "2027",
    algorithm: "ECDSA-SHA256",
    curve: "P-256",
    signingcurve: "P-384",
    index: "123",
    operator: "Google",
    name: "Argon2026h2",
    family: "Argon",
    id: "EjR5",
    url: "ct.googleapis.com",
    state: "usable",
    api: '"Static CT"',
  };
  const names = {
    ...fieldNames,
    type: "Entry type",
    serial: "Serial number",
    logged: "Logged date",
    expires: "Expiry date",
    index: "Entry index",
    name: "Log name",
    family: "Log family",
    url: "Endpoint URL",
    state: "Log state",
    api: "Log API",
  };
  const keys = Object.keys(names);
  const quick = $("quickFields"),
    browse = $("browseFields"),
    catalog = $("fieldCatalog");
  for (const key of keys) field.add(new Option(names[key], key));
  const logKeys = Object.keys(logFields(logs[0]));
  function group(title, fields) {
    return `<section><h3>${title}</h3>${fields
      .map(
        (key) =>
          `<button data-field="${key}"><span>${names[key]}</span><small><span class="queryKey">${key}:</span>${esc(examples[key])}</small></button>`,
      )
      .join("")}</section>`;
  }
  catalog.innerHTML =
    group(
      "Certificates and entries",
      keys.filter((k) => !logKeys.includes(k)),
    ) + group("Logs", logKeys);
  function showCatalog(open) {
    catalog.hidden = !open;
    if (open) catalog.scrollTop = 0;
    browse.setAttribute("aria-expanded", String(open));
    browse.textContent = open ? "Hide filters" : "All filters";
  }
  browse.onclick = () => showCatalog(catalog.hidden);
  function updateFields() {
    showCatalog(false);
    const text = input.value;
    const word = /(?:^|\s)([a-z]+)$/i.exec(text)?.[1]?.toLowerCase();
    const partial =
      word &&
      !filters.some((f) => f.end === text.length) &&
      !(text.match(/["“”]/g)?.length % 2);
    const matches = !text.trim()
      ? ["issuer", "type", "dns", "serial"]
      : partial
        ? keys
            .filter(
              (k) =>
                k.startsWith(word) ||
                names[k]
                  .toLowerCase()
                  .split(" ")
                  .some((w) => w.startsWith(word)),
            )
            .slice(0, 4)
        : [];
    const pending = filters.find(
      (f) => f.start === f.end && f.end === text.length,
    );
    quick.innerHTML = pending
      ? `<span>Example&nbsp; <span class="queryKey">${pending.key}:</span>${esc(examples[pending.key])}</span>`
      : matches.length
        ? "Filter by " +
          matches
            .map(
              (k) =>
                `<button data-field="${k}" title="${names[k]}">${k}:</button>`,
            )
            .join("")
        : "";
    quick.replaceFrom = partial ? text.length - word.length : text.length;
  }
  function insertField(event) {
    const key = event.target.closest("[data-field]")?.dataset.field;
    if (!Object.hasOwn(names, key)) return;
    const text = input.value;
    const pending = filters.find(
      (f) => f.start === f.end && f.end === text.length,
    );
    const start =
      event.currentTarget === quick
        ? quick.replaceFrom
        : (pending?.index ?? text.length);
    const gap = start && !/\s/.test(text[start - 1]) ? " " : "";
    input.setRangeText(gap + key + ":", start, text.length, "end");
    input.focus();
    input.oninput();
  }
  quick.onclick = catalog.onclick = insertField;
  $("filterTools").onkeydown = (event) => {
    if (event.key === "Escape" && !catalog.hidden) {
      event.preventDefault();
      showCatalog(false);
      input.focus();
    }
  };
  // Keep editing, selection and undo native. Only the visual copy gets markup.
  const syntax = $("querySyntax");
  function alignSyntax() {
    syntax.scrollLeft = input.scrollLeft;
  }
  const menu = $("filterChoices");
  let filters = [],
    activeFilter,
    choices = [],
    highlighted = -1;
  let algorithms = new Set(),
    waitingForAlgorithms = false;
  function dismissChoices() {
    waitingForAlgorithms = false;
    menu.hidden = true;
    activeFilter = null;
    highlighted = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }
  function suggest() {
    dismissChoices();
    const caret = input.selectionStart ?? input.value.length;
    const filter = filters.find((f) => caret >= f.start && caret <= f.end);
    if (!filter) return;
    const curves = ["P-256", "P-384", "P-521", "P-224"];
    const values = {
      curve: curves,
      signingcurve: curves,
      type: ["cert", "precert"],
      state: Object.values(labels),
      api: ["RFC 6962", "Static CT"],
      algorithm: [...algorithms].sort(),
    }[filter.key];
    if (!values) return;
    waitingForAlgorithms = filter.key === "algorithm" && !values.length;
    const partial = searchText(input.value.slice(filter.start, caret)).replace(
      /["“”\s]/g,
      "",
    );
    const compact = (value) => searchText(value).replaceAll(" ", "");
    if (values.some((v) => compact(v) === partial)) return;
    choices = values.filter((v) => compact(v).startsWith(partial));
    if (!choices.length) return;
    activeFilter = filter;
    menu.innerHTML = choices
      .map(
        (v, i) =>
          `<span role="option" aria-selected="false" id="filterChoice${i}" data-choice="${i}">${esc(v)}</span>`,
      )
      .join("");
    menu.scrollTop = 0;
    menu.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }
  function choose(i) {
    const { start, end, key } = activeFilter;
    const value = key === "state" ? choices[i].toLowerCase() : choices[i];
    const quoted = /\s/.test(value) ? '"' + value + '"' : value;
    input.setRangeText(
      quoted + (end === input.value.length ? " " : ""),
      start,
      end,
      "end",
    );
    input.focus();
    input.oninput();
    dismissChoices();
  }
  menu.onmousedown = (event) => event.preventDefault();
  menu.onclick = (event) => {
    const option = event.target.closest("[data-choice]");
    if (option && activeFilter) choose(Number(option.dataset.choice));
  };
  input.onblur = dismissChoices;
  input.onclick = suggest;
  input.onkeyup = (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) suggest();
  };
  function paintQuery() {
    filters = [];
    const text = input.value;
    let html = "",
      cursor = 0;
    // Tokenize before escaping so quoted values can contain spaces or colons.
    const first = text.search(/\S/);
    const tokens = /(?:[^\s"“”]+|["“”][^"“”]*["“”]?)+/g;
    for (const { 0: token, index } of text.matchAll(tokens)) {
      if (index < cursor) continue;
      const serial =
        index === first &&
        /^serial(?:\s+number)?\s*[:=]\s*/i.exec(text.slice(index));
      const prefix = serial || /^([a-z]+):/i.exec(token);
      if (
        !prefix ||
        (!serial && !Object.hasOwn(fieldNames, prefix[1].toLowerCase()))
      )
        continue;
      const start = index + prefix[0].length;
      let end = index + token.length;
      if (serial || prefix[1].toLowerCase() === "serial") {
        const value = text
          .slice(start)
          .match(
            /^(?:(?:[a-f\d]{2}\s+)+[a-f\d]{2}(?=\s|$)|["“”][^"“”]*["“”]?|\S*)/i,
          );
        end = start + value[0].length;
      }
      filters.push({
        index,
        key: serial ? "serial" : prefix[1].toLowerCase(),
        start,
        end,
      });
      html +=
        esc(text.slice(cursor, index)) +
        `<span class="queryKey">${esc(prefix[0])}</span><span class="queryValue">${esc(text.slice(start, end))}</span>`;
      cursor = end;
    }
    updateFields();
    syntax.innerHTML = html ? html + esc(text.slice(cursor)) : "";
    alignSyntax();
  }
  input.onscroll = alignSyntax;
  function resultRow({ l, r, reasons: remote }, i) {
    const reasons = new Map();
    function capture(key, text, needle) {
      const id = key + "\n" + text;
      if (!reasons.has(id)) reasons.set(id, { key, text, ranges: [] });
      const pos = searchText(text).indexOf(searchText(needle));
      if (pos >= 0) reasons.get(id).ranges.push([pos, pos + needle.length]);
    }
    if (remote) {
      for (const match of remote) capture(...match);
      for (const t of terms) matchesLog(l, [t], capture);
    } else if (r) matchesEntry(r, terms, capture, logFields(l));
    else matchesLog(l, terms, capture);
    function highlight({ text, ranges }) {
      ranges.sort((a, b) => a[0] - b[0]);
      let cursor = 0,
        html = "";
      for (const [start, end] of ranges) {
        if (end <= cursor) continue;
        html +=
          esc(text.slice(cursor, start)) +
          "<mark>" +
          esc(text.slice(Math.max(cursor, start), end)) +
          "</mark>";
        cursor = end;
      }
      return html + esc(text.slice(cursor));
    }
    const matches = [...reasons.values()];
    const title = r ? r.Names?.[0] || r.Subject || r.Kind : l.raw.description;
    const main = matches.find((m) => m.text === title);
    const detail = r
      ? r.Kind +
        " · " +
        l.raw.description +
        " · #" +
        fmt(r.Index) +
        " · " +
        (r.Timestamp || "").slice(0, 10)
      : "Log · " + l.op + " · " + labels[l.state] + " · " + l.kind;
    const issuer =
      matches.some((m) => m.key === "serial") &&
      r?.Issuer &&
      !matches.some((m) => m.key === "issuer")
        ? "<small>" + esc(r.Issuer) + "</small>"
        : "";
    const why = matches
      .filter((m) => m !== main)
      .map(
        (m) =>
          `<small class="reason">${fieldNames[m.key]} · ${highlight(m)}</small>`,
      )
      .join("");
    const symbol = ctGlyph(
      r ? (r.Kind === "Precertificate" ? "precert" : "cert") : "log",
      24,
      "resultIcon",
    );
    return `<button data-hit="${i}"><strong>${main ? highlight(main) : esc(title)}</strong><small>${esc(detail)}</small>${why}${issuer}${symbol}</button>`;
  }
  function display() {
    const start = page * pageSize;
    found.innerHTML =
      hits
        .slice(start, start + pageSize)
        .map((hit, i) => resultRow(hit, start + i))
        .join("") || "<p>No matches in the searched records.</p>";
    found.scrollTop = 0;
    $("priorFind").disabled = page === 0;
    $("nextFind").disabled = start + pageSize >= hits.length;
    $("findPage").textContent = hits.length
      ? fmt(start + 1) +
        "–" +
        fmt(Math.min(start + pageSize, hits.length)) +
        " of " +
        fmt(hits.length)
      : "0 results";
  }
  const dateInput = $("archiveDate");
  const dated = () => hosted && !!dateInput.value;
  const archiveButton = $("scanArchive");
  let sampleDays = [], request, cursors = [], catalogRequest;
  function archiveActions() {
    archiveButton.hidden = !hosted || !sampleDays.length;
    archiveButton.textContent = dated() ? "Search on server" : "Search all dates on server";
    archiveButton.disabled = !!request || !searchTerms(input.value).length || kind.value === "logs";
  }
  async function loadSampleDays() {
    const controller = catalogRequest = new AbortController();
    sampleDays = [];
    dateInput.replaceChildren(new Option("Local index", ""));
    $("archiveHint").textContent = "Loading sample dates…";
    try {
      const response = await ctFetch("/ct-api/index?days", {
        cache: "no-store", signal: controller.signal,
      });
      if (!response.ok) throw Error();
      const days = await response.json();
      if (controller.signal.aborted) return;
      if (!Array.isArray(days)) throw Error();
      sampleDays = days;
      if (days.length) dateInput.add(new Option("All sample dates", "all"));
      for (const day of days) dateInput.add(new Option(day + " UTC", day));
      $("archiveHint").textContent = days.length
        ? fmt(days.length) + " UTC days available"
        : "No server samples yet.";
      archiveActions();
    } catch {
      if (!controller.signal.aborted) $("archiveHint").textContent = "Sample days unavailable.";
    }
  }
  // The shared upload quota can pause a long search. Resume the same day
  // unless the user edits the query, changes source or closes the dialog.
  function pauseSearch(signal, ms) {
    return new Promise((resolve) => {
      const timeout = setTimeout(finish, ms);
      function finish() {
        clearTimeout(timeout);
        signal.removeEventListener("abort", finish);
        resolve();
      }
      signal.addEventListener("abort", finish);
    });
  }
  function clearPage() {
    hits = [];
    found.innerHTML = "";
    $("findPage").textContent = "";
    $("priorFind").disabled = $("nextFind").disabled = true;
  }
  async function search(remotePage = null) {
    request?.abort();
    request = null;
    if (!remotePage) cursors = [{ index: 0, cursor: null, offset: 0 }];
    clearTimeout(timer);
    const id = ++generation;
    const mode = kind.value;
    const query = searchTerms(input.value).map((t) =>
      field.value &&
      !(t.includes(":") && Object.hasOwn(fieldNames, t.split(":")[0])) &&
      !/^#[\d,]+$/.test(t)
        ? field.value + ":" + t
        : t,
    );
    const external = $("serialLookup");
    const serial = mode !== "logs" && serialLookup(query);
    external.hidden = !serial;
    if (serial) {
      external.href = "https://crt.sh/?serial=" + serial;
      external.textContent =
        "Look up serial " + serial.toUpperCase() + " on crt.sh ↗";
    }
    const state = query.some((t) => t.startsWith("state:"))
      ? ""
      : $("state").value;
    const scoped = logs.filter((l) => !state || l.state === state);
    const byID = new Map(scoped.map((l) => [l.raw.log_id, l]));
    $("archiveHint").hidden = dated();
    $("startupNote").hidden = dated();
    archiveActions();
    if (dated()) {
      clearPage();
      const all = dateInput.value === "all";
      const days = all ? sampleDays : [dateInput.value];
      if (remotePage === null || archiveButton.disabled) {
        coverage.textContent = mode === "logs" ? "Choose an entry type for date search." :
          query.length ? "Press Enter to search " + (all ? "all sample dates" : "this UTC day") + " on the server." :
          "Enter a keyword or filter to search server samples.";
        return;
      }
      const scope = {};
      for (const l of scoped) {
        if (mode === "current" && l.raw.log_id !== current?.raw.log_id) continue;
        scope[l.raw.log_id] = query.reduce((mask,t,i) =>
          matchesLog(l,[t]) ? mask | (1 << i) : mask, 0);
      }
      request = new AbortController();
      const { signal } = request;
      archiveButton.disabled = true;
      let { index, cursor, offset } = cursors[remotePage];
      let scanned = 0, missing = 0;
      try {
        while (index < days.length) {
          const day = days[index];
          const progress = all ? " · Day " + (index + 1) + " of " + days.length : "";
          coverage.textContent = "Searching " + day + " UTC" + progress + "…";
          const response = await ctFetch("/ct-api/history", {
            method: "POST", headers: {"Content-Type":"application/json"},
            body: JSON.stringify({ day, terms: query, mode, scope, cursor }),
            signal,
          });
          if (generation !== id) return;
          if (all && response.status === 429 && response.headers.get("Retry-After") === "60") {
            coverage.textContent = "Search paused for one minute by the server" + progress;
            await pauseSearch(signal, 60000);
            if (generation !== id) return;
            continue;
          }
          if (!response.ok) throw Error(response.status === 429 ? "Too many searches. Try again in a minute." :
            response.status === 400 ? "Check the date and use up to 12 search terms." : "Date search unavailable.");
          const data = await response.json();
          if (generation !== id) return;
          scanned += data.scanned;
          missing += data.missing || 0;
          if (!data.results.length && index + 1 < days.length) {
            index++;
            cursor = null;
            offset = 0;
            continue;
          }
          terms = query;
          page = remotePage;
          hits = data.results.map(hit => ({l:byID.get(hit.id), r:hit.row, reasons:hit.reasons}));
          coverage.textContent = (hits.length || !all ? day + " UTC" + progress : "End of archive") +
            " · " + fmt(scanned) + " sampled entries scanned" +
            (missing ? " · Partial read" : "") + (state ? " · " + labels[state] + " only" : "");
          found.innerHTML = hits.map(resultRow).join("") || (all
            ? (page ? "<p>No further matches in older samples.</p>" : "<p>No matches across available sample dates.</p>")
            : data.scanned ? "<p>No matches in this day’s samples.</p>" : "<p>No samples available for these logs on this day.</p>");
          found.scrollTop = 0;
          const end = offset + hits.length;
          $("findPage").textContent = hits.length ? fmt(offset+1) + "–" + fmt(end) + " of " + fmt(data.total) +
            (all ? " on this day" : "") : "0 results";
          $("priorFind").disabled = !page;
          const more = hits.length && end < data.total;
          $("nextFind").disabled = !more && index + 1 >= days.length;
          // Skip already checked empty days when navigating back.
          cursors[page] = { index, cursor, offset };
          cursors[page+1] = more
            ? { index, cursor: data.results.at(-1).order, offset: end }
            : { index: index + 1, cursor: null, offset: 0 };
          break;
        }
      } catch (error) {
        if (generation === id) {
          coverage.textContent = error.message;
          page = remotePage;
          $("priorFind").disabled = !page;
        }
      } finally {
        if (generation === id) {
          request = null;
          archiveActions();
        }
      }
      return;
    }
    const directory =
      !mode || mode === "logs"
        ? scoped.filter((l) => matchesLog(l, query)).map((l) => ({ l }))
        : [];
    const availableAlgorithms = new Set();
    const entries = [],
      related = [];
    const metadata = new Map(scoped.map((l) => [l, logFields(l)]));
    let precerts = 0,
      count = 0,
      failed = false;
    if (mode !== "logs") {
      coverage.textContent = "Searching…";
      try {
        for await (const rows of ctIndex.batches(
          mode === "current" ? current.raw.log_id : null,
        )) {
          if (id !== generation) return;
          for (const r of rows) {
            const l = byID.get(r.log);
            if (!l) continue;
            count++;
            if (r.Kind === "Precertificate") precerts++;
            if (
              (mode === "cert" && r.Kind !== "Certificate") ||
              (mode === "precert" && r.Kind !== "Precertificate")
            )
              continue;
            if (r.Algorithm) availableAlgorithms.add(r.Algorithm);
            if (matchesEntry(r, query)) entries.push({ l, r });
            else if (matchesEntry(r, query, undefined, metadata.get(l)))
              related.push({ l, r });
          }
        }
      } catch {
        failed = true;
      }
      if (id !== generation) return;
      const newest = (a, b) =>
        (b.r.Timestamp || "").localeCompare(a.r.Timestamp || "");
      entries.sort(newest);
      related.sort(newest);
    }
    algorithms = availableAlgorithms;
    if (waitingForAlgorithms && algorithms.size) suggest();
    coverage.textContent =
      (mode === "current" ? current.raw.description + " · " : "") +
      [
        mode === "logs"
          ? ""
          : failed
            ? "Index unavailable"
            : fmt(count) + " indexed entries",
        !mode || mode === "logs" ? fmt(scoped.length) + " logs" : "",
        state ? labels[state] + " only" : "",
      ]
        .filter(Boolean)
        .join(" · ");
    terms = query;
    page = 0;
    // Keep direct certificate and log matches ahead of entries found via their log.
    hits = [...entries, ...directory, ...related];
    display();
    if (!hits.length && filters.some((f) => f.start === f.end)) {
      found.innerHTML = "";
      $("findPage").textContent = "";
      return;
    }
    if (!hits.length && !failed && mode !== "logs") {
      const lookingForPrecert =
        query.some(
          (t) => t === "type:precert" || t === "type:precertificate",
        ) || mode === "precert";
      const subset = lookingForPrecert
        ? fmt(precerts) + " indexed precertificates"
        : fmt(count) + " indexed entries";
      found.innerHTML =
        "<p>No matches among " +
        subset +
        '.</p><button class="moreCoverage" data-expand>Expand search coverage…</button>';
    }
  }
  function scanOptions() {
    const single = $("scanLogs").value === "current";
    $("scanRange").hidden = $("rangeFields").hidden = !single;
    $("scanRecent").disabled = !targets().length;
    $("scanRange").disabled = !permitted(current);
    $("collectHint").textContent = single
      ? current.raw.description +
        " · Choose up to 4,096 entries or fetch the latest 32 available."
      : "Fetch up to 32 recent entries per log (" +
        targets().length +
        " logs). This contacts each operator and may take several minutes.";
  }
  function toggleAdvanced(show) {
    $("criteria").hidden = !show;
    $("advanced").setAttribute("aria-expanded", show);
    $("advanced").textContent =
      kind.value || field.value ? "Advanced •" : "Advanced";
  }
  const help = $("hint"),
    icon = $("helpButton");
  function showAbout(about, focus = true) {
    $("helpTopics").hidden = about;
    $("aboutApp").hidden = !about;
    if (focus) (about ? $("showHelp") : $("showAbout")).focus();
  }
  $("showHelp").onclick = () => showAbout(false);
  $("showAbout").onclick = () => showAbout(true);
  let helping = false;
  function placeHelp() {
    if (!helping) return;
    const box = icon.getBoundingClientRect();
    if (box.bottom <= 0) {
      help.hidePopover();
      return;
    }
    help.style.setProperty("--help-top", Math.round(box.bottom + 12) + "px");
    help.style.setProperty(
      "--help-tip",
      Math.round(innerWidth - box.left - box.width / 2 - 8) + "px",
    );
  }
  help.onbeforetoggle = (event) => {
    helping = event.newState === "open";
    if (helping) {
      showAbout(false, false);
      $("helpTopics").scrollTop = 0;
    }
    icon.setAttribute("aria-expanded", String(helping));
    placeHelp();
  };
  globalThis.addEventListener?.("resize", placeHelp);
  globalThis.addEventListener?.("scroll", placeHelp);
  function open() {
    current = selectedLog;
    $("findCurrent").disabled = !current;
    $("scanCurrent").disabled = !permitted(current);
    $("scanLogs").value = "usable";
    $("scanStart").value = $("index").value || "0";
    $("collect").open = false;
    $("scanNote").textContent = "";
    kind.value = field.value = input.value = "";
    dismissChoices();
    paintQuery();
    toggleAdvanced(false);
    scanOptions();
    if (helping) help.hidePopover();
    dialog.showModal();
    $("archiveControls").hidden = !hosted;
    dateInput.value = "";
    if (hosted) loadSampleDays();
    input.focus();
    search();
  }
  $("advanced").onclick = () => toggleAdvanced($("criteria").hidden);
  kind.onchange = field.onchange = () => {
    toggleAdvanced(true);
    search();
  };
  $("resetFind").onclick = () => {
    kind.value = field.value = "";
    toggleAdvanced(true);
    search();
  };
  dateInput.onchange = () => search();
  archiveButton.onclick = () => {
    if (!dated()) dateInput.value = "all";
    return search(0);
  };

  $("scanLogs").onchange = scanOptions;
  $("query").onclick = open;
  const mac = /Mac|iPhone|iPad/.test(
    globalThis.navigator?.platform || globalThis.navigator?.userAgent || "",
  );
  const chord = mac ? "⇧⌘" : "Ctrl+Shift+";
  $("query").title = "Search indexed entries and the log directory (" + chord + "F)";
  $("openLocate").title = "Locate by website, certificate or leaf hash (" + chord + "L)";
  $("searchKeys").textContent = chord + "F";
  $("locateKeys").textContent = chord + "L";
  document.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      !(event.ctrlKey || event.metaKey) ||
      !event.shiftKey ||
      dialog.open ||
      $("locate").open ||
      $("quick").open ||
      $("ctTour").open
    )
      return;
    const key = event.key.toLowerCase();
    if (key !== "f" && key !== "l") return;
    event.preventDefault();
    if (!event.repeat) $(key === "l" ? "openLocate" : "query").click();
  });
  $("closeFind").onclick = () => dialog.close();
  dialog.onclose = () => {
    dismissChoices();
    generation++;
    clearTimeout(timer);
    scan?.abort();
    catalogRequest?.abort();
    request?.abort();
    hits = [];
    found.innerHTML = "";
  };
  input.oninput = () => {
    paintQuery();
    suggest();
    $("serialLookup").hidden = true;
    generation++;
    clearTimeout(timer);
    hits = [];
    found.innerHTML = "";
    $("findPage").textContent = "";
    $("priorFind").disabled = $("nextFind").disabled = true;
    if (dated()) search();
    else {
      archiveActions();
      timer = setTimeout(search, 120);
    }
  };
  input.onkeydown = async (event) => {
    if (event.isComposing) return;
    if (activeFilter) {
      const { key } = event;
      if (key === "Escape") {
        event.preventDefault();
        dismissChoices();
        return;
      }
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        const n = choices.length;
        highlighted =
          key === "ArrowDown"
            ? (highlighted + 1) % n
            : highlighted <= 0
              ? n - 1
              : highlighted - 1;
        for (const [i, option] of Array.from(menu.children).entries())
          option.setAttribute("aria-selected", String(i === highlighted));
        input.setAttribute(
          "aria-activedescendant",
          "filterChoice" + highlighted,
        );
        menu.children[highlighted]?.scrollIntoView({ block: "nearest" });
        return;
      }
      if ((key === "Tab" && !event.shiftKey) || key === "Enter") {
        event.preventDefault();
        choose(Math.max(0, highlighted));
        return;
      }
    }
    if (event.key !== "Enter" && event.key !== "ArrowDown") return;
    event.preventDefault();
    if (dated()) return event.key === "Enter" && !archiveButton.disabled && search(0);
    const pending = search();
    const token = generation;
    await pending;
    if (generation !== token) return;
    const first = found.querySelector("button");
    if (event.key === "Enter") first?.click();
    else first?.focus();
  };
  $("priorFind").onclick = () => {
    if (dated()) return search(page-1);
    page--;
    display();
  };
  $("nextFind").onclick = () => {
    if (dated()) return search(page+1);
    page++;
    display();
  };
  found.onclick = (event) => {
    const button = event.target.closest("button");
    if (button?.dataset.expand !== undefined) {
      toggleAdvanced(true);
      $("collect").open = true;
      $("scanLogs").focus();
      return;
    }
    if (!button) return;
    const { l, r } = hits[Number(button.dataset.hit)];
    dialog.close();
    visitLogEntry(l, r);
  };
  ctIndex.db.then(
    (conn) =>
      ($("storageNote").textContent = conn
        ? "This browser keeps public metadata. Imported files are excluded. Reloading restores the server snapshot."
        : "Storage unavailable. The index lasts until you reload."),
  );
  const startup = new AbortController();
  function showSync(state, hasEntries) {
    if (state.headHistory || state.missed)
      ctMeasures.setHeadHistory(state.headHistory, state.daily, state.missed);
    if (state.heads) ctMeasures.ingest(state.heads);
    const note = $("startupNote");
    if (state.snapshots) {
      const latest = state.snapshots[0];
      note.textContent = latest
          ? "Latest sample · " +
            new Date(Number(latest)).toLocaleString() +
            (state.failed ? " · " + state.failed + " logs unavailable" : "")
          : "Waiting for the first public snapshot.";
    } else
      note.textContent = state.running
        ? state.total
          ? "Indexing usable logs… " + state.done + " / " + state.total
          : "Checking usable logs…"
        : state.total
          ? state.failed
            ? state.failed + " logs unavailable during startup"
            : ""
          : "";
    if (
      hasEntries && !dated() &&
      dialog.open &&
      !page &&
      !found.contains?.(document.activeElement)
    )
      search();
  }
  syncStartupIndex(ctIndex, showSync, startup.signal).catch((error) => {
    if (!startup.signal.aborted)
      $("startupNote").textContent = error.name === "QuotaExceededError"
        ? "Browser storage full. Clear the local index to free space."
        : error.message;
  });
  $("clearSearchIndex").onclick = async () => {
    if (!confirm("Remove all indexed CT metadata from this browser?")) return;
    try {
      startup.abort();
      $("startupNote").textContent = "";
      await ctIndex.clear();
      recentIssues.clear();
      await search();
    } catch {
      $("scanNote").textContent = "Could not clear the local index.";
    }
  };
  async function collect(recent) {
    const start = Number($("scanStart").value),
      count = Number($("scanCount").value);
    const note = $("scanNote");
    if (
      !recent &&
      (!$("scanStart").value ||
        !Number.isSafeInteger(start) ||
        start < 0 ||
        !Number.isInteger(count) ||
        count < 1 ||
        count > 4096 ||
        !Number.isSafeInteger(start + count))
    ) {
      note.textContent = "Enter a valid start index and 1–4,096 entries.";
      return;
    }
    if (scan) return;
    const batch = targets();
    const controller = (scan = new AbortController());
    const signal = controller.signal;
    let lastUpdate = Date.now();
    let read = 0,
      failed = 0,
      lastError = "";
    for (const id of [
      "scanLogs",
      "scanStart",
      "scanCount",
      "scanRange",
      "scanRecent",
      "clearSearchIndex",
    ])
      $(id).disabled = true;
    $("stopScan").hidden = false;
    try {
      for (const [i, l] of batch.entries()) {
        if (signal.aborted) break;
        const status = () =>
          (note.textContent =
            i +
            1 +
            " / " +
            batch.length +
            " · " +
            l.raw.description +
            " · " +
            fmt(read) +
            " entries read");
        status();
        try {
          const [from, end] = recent
            ? await recentRange(l, signal)
            : [
                start,
                Math.min(
                  start + count,
                  l.info.final_tree_head?.tree_size ?? Infinity,
                ),
              ];
          if (end <= from) throw Error("Start is outside the final tree");
          await collectEntries(l, from, end, signal, async (rows) => {
            await ctIndex.save(l, rows);
            read += rows.length;
            if (dialog.open && Date.now() - lastUpdate > 2000) {
              lastUpdate = Date.now();
              search();
            }
            if (!recent) $("scanStart").value = String(rows.at(-1).Index + 1);
            status();
          });
        } catch (error) {
          if (signal.aborted) break;
          failed++;
          lastError = error.message;
          if (
            error instanceof VerificationRequired ||
            error.name === "QuotaExceededError"
          )
            break;
        }
      }
    } finally {
      note.textContent =
        (signal.aborted ? "Stopped · " : "") +
        fmt(read) +
        " entries read" +
        (failed
          ? " · " +
            failed +
            " failed logs" +
            (batch.length === 1 ? " · " + lastError : "")
          : "");
      scan = null;
      for (const id of [
        "scanLogs",
        "scanStart",
        "scanCount",
        "scanRange",
        "scanRecent",
        "clearSearchIndex",
      ])
        $(id).disabled = false;
      scanOptions();
      $("stopScan").hidden = true;
      if (dialog.open) search();
    }
  }
  $("stopScan").onclick = () => scan?.abort();
  $("scanRecent").onclick = () => collect(true);
  $("scanRange").onclick = () => collect(false);
})();
