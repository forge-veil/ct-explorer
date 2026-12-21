"use strict";

// Draw with replacement across the concatenated ranges. Every eligible
// position has equal probability, regardless of operator or log size.
function ctPopulation(observations) {
  let total = 0;
  const ranges = [];
  for (const { log, size } of observations) {
    if (bundled.get(log.raw.name) !== log.raw.log_id) continue;
    const length = log.kind === "Static CT" ? size - (size % 256) : size;
    if (!length) continue;
    total += length;
    ranges.push({ log, length, end: total });
  }
  if (!Number.isSafeInteger(total)) return { total: 0, ranges: [] };
  return { total, ranges };
}
function ctDraw(population, random = Math.random) {
  const offset = Math.floor(random() * population.total);
  const { log, length, end } = population.ranges.find((r) => offset < r.end);
  return { log, index: offset - (end - length) };
}
function ctInterval(n, total) {
  // Wilson score limits for a single proportion, conditional on response.
  const z = 1.96,
    p = n / total,
    d = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / d;
  const radius =
    (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / d;
  return [Math.max(0, center - radius), Math.min(1, center + radius)];
}

const ctMeasures = (() => {
  const panel = $("analyticsPanel"),
    storage = "ct.headHistory.v1";
  const history = new Map(),
    allowed = new Set(bundled.values());
  const fmt = (n) => n.toLocaleString("en-US");
  const pct = (n) => (100 * n).toFixed(1) + "%";
  const stamp = (at) =>
    new Date(at).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  const valid = (h) =>
    Number.isSafeInteger(h?.size) &&
    h.size >= 0 &&
    Number.isSafeInteger(h.at) &&
    h.at > 0 &&
    h.at < 8640000000000000;
  let mode = "",
    scope = [],
    job,
    report,
    notice = "",
    volatile = false,
    order = "size",
    direction = -1,
    filter = "";
  try {
    for (const [id, rows] of JSON.parse(
      localStorage.getItem(storage) || "[]",
    )) {
      if (allowed.has(id) && Array.isArray(rows))
        history.set(id, rows.filter(valid).slice(-24));
    }
  } catch {
    volatile = true;
  }
  function ingest(heads) {
    let changed = false;
    for (const [id, h] of Object.entries(heads)) {
      if (!allowed.has(id) || !valid(h)) continue;
      const series = history.get(id) || [];
      if (series.length && series.at(-1).at >= h.at) continue;
      history.set(id, [...series, { size: h.size, at: h.at }].slice(-24));
      changed = true;
    }
    if (!changed) return;
    try {
      localStorage.setItem(storage, JSON.stringify([...history]));
    } catch {
      volatile = true;
    }
    if (mode && !job) draw();
  }
  function observations() {
    return scope.map((log) => {
      const final = log.info.final_tree_head?.tree_size;
      if (Number.isSafeInteger(final) && final >= 0)
        return { log, size: final, final: true };
      const series = history.get(log.raw.log_id);
      const last = series?.at(-1);
      return { log, ...last, series };
    });
  }
  function close() {
    job?.abort();
    job = null;
    mode = "";
    scope = [];
    notice = "";
  }
  function show(next, logs) {
    close();
    mode = next;
    scope = logs;
    filter = "";
    panel.scrollTop = 0;
    draw();
  }
  const metrics = (items) =>
    '<div class="analysisStats">' +
    items
      .map(
        ([label, value]) =>
          `<div><small>${label}</small><strong>${value}</strong></div>`,
      )
      .join("") +
    "</div>";
  function operatorShares(rows, total, title) {
    const totals = new Map();
    for (const { log, size } of rows)
      totals.set(log.op, (totals.get(log.op) || 0) + size);
    const sorted = [...totals].sort((a, b) => b[1] - a[1]);
    return `<section class="operatorSizes"><h3>${title}</h3>${sorted
      .map(
        ([name, n]) => `
      <div class="shareLine"><span>${esc(name)}</span><b>${total ? pct(n / total) : "—"}</b>
      <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="${(100 * n) / (total || 1)}" height="6" fill="var(--blue)"/></svg>
      <small>${fmt(n)}</small></div>`,
      )
      .join("")}</section>`;
  }
  function delta(row) {
    const previous = row.series?.at(-2);
    return previous ? row.size - previous.size : null;
  }
  function treeRows(rows) {
    const term = filter.trim().toLowerCase();
    const values = {
      name: (r) => r.log.raw.description,
      size: (r) => r.size,
      change: delta,
    };
    const visible = rows.filter((r) =>
      [r.log.raw.description, r.log.op, r.log.kind].some((t) =>
        t?.toLowerCase().includes(term),
      ),
    );
    visible.sort((a, b) => {
      const x = values[order](a),
        y = values[order](b);
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return direction * (order === "name" ? x.localeCompare(y) : x - y);
    });
    const heading = [
      ["name", "Log"],
      ["size", "Entries"],
      ["change", "Change"],
    ]
      .map(
        ([key, label]) =>
          `<button data-sort="${key}" aria-pressed="${order === key}">${label}${order === key ? (direction === 1 ? " ↑" : " ↓") : ""}</button>`,
      )
      .join("");
    return (
      `<div class="sizeHead">${heading}</div>` +
      (visible
        .map((r) => {
          const series = r.series || [],
            change = delta(r);
          const name = esc(r.log.raw.description);
          const line = `<span title="${name}">${name}</span><b>${r.size == null ? "Unavailable" : fmt(r.size)}</b><small>${r.final ? "Final" : change == null ? "—" : (change > 0 ? "+" : "") + fmt(change)}</small>`;
          if (!series.length) return `<div class="sizeRow">${line}</div>`;
          return `<details data-id="${esc(r.log.raw.log_id)}"><summary class="sizeRow">${line}</summary>${historyRows(series)}</details>`;
        })
        .join("") || "<p>No matching logs.</p>")
    );
  }
  function updateTable() {
    const table = panel.querySelector(".sizeTable");
    if (!table) return;
    const open = new Set(
      Array.from(table.querySelectorAll("details[open]"), (d) => d.dataset.id),
    );
    table.innerHTML = treeRows(observations());
    for (const d of table.querySelectorAll("details"))
      d.open = open.has(d.dataset.id);
  }
  panel.addEventListener("input", (event) => {
    if (event.target.id !== "sizeFilter") return;
    filter = event.target.value;
    updateTable();
  });
  function historyRows(series) {
    const first = series[0],
      last = series.at(-1);
    const elapsed = last.at - first.at;
    const rate =
      elapsed >= 60000 && last.size >= first.size
        ? ((last.size - first.size) * 3600000) / elapsed
        : null;
    const detail =
      rate == null
        ? ""
        : `<p class="sizeHistory">Average growth <span>${fmt(Math.round(rate))} / hour · ${fmt(Math.round(rate * 24))} / day</span></p>`;
    return (
      detail +
      series
        .slice()
        .reverse()
        .map(
          (h) =>
            `<p class="sizeHistory"><time>${stamp(h.at)}</time><span>${fmt(h.size)}</span></p>`,
        )
        .join("")
    );
  }
  function readable(r) {
    return !r.final && bundled.get(r.log.raw.name) === r.log.raw.log_id;
  }
  function observed(rows, known) {
    const sum = known.reduce((sum, r) => sum + r.size, 0);
    const tiled = rows.filter((r) => r.log.kind === "Static CT").length;
    const targets = rows.filter(readable);
    const measured = known.filter((r) => r.at);
    const oldest = Math.min(...measured.map((r) => r.at)),
      newest = Math.max(...measured.map((r) => r.at));
    const times = measured.length
      ? "Measurements · " +
        stamp(oldest) +
        (stamp(newest) !== stamp(oldest) ? " – " + stamp(newest) : "")
      : "";
    const measuredCount = known.length;
    return `<div class="measureHeader"><h2>Log activity</h2>
      <button data-measure="refresh" ${targets.length ? "" : "disabled"}>${ctGlyph("refresh", 14)} Refresh sizes</button></div>
      <p>${esc(op || "All operators")} · ${times || "Directory and saved tree sizes"}${volatile ? " · Session only" : ""}</p>
      ${metrics([
        ["Reported entries", known.length ? fmt(sum) : "—"],
        ["Logs measured", measuredCount + " / " + rows.length],
        ["Operators measured", fmt(new Set(known.map((r) => r.log.op)).size)],
        [
          "Average tree size",
          measuredCount ? fmt(Math.round(sum / measuredCount)) : "—",
        ],
      ])}
      <div class="observedGrid"><div>
      <section class="apiSplit"><h3>Logs by API</h3>
      <svg viewBox="0 0 100 9" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="9" fill="var(--chartSecond)"/><rect width="${(100 * tiled) / rows.length}" height="9" fill="var(--blue)"/></svg>
      <p class="apiKey">Static CT · ${tiled}<span>RFC 6962 · ${rows.length - tiled}</span></p></section>
      ${known.length ? operatorShares(known, sum, "Entries by operator") : "<p>No sizes recorded yet. Refresh sizes to measure available logs.</p>"}
      </div><section><div class="sizeTools"><h3>Tree sizes</h3><input type="search" id="sizeFilter" aria-label="Filter tree sizes" placeholder="Filter logs" value="${esc(filter)}"></div>
      <div class="sizeTable">${treeRows(rows)}</div></section></div>`;
  }
  function describe(r) {
    const days = (Date.parse(r.Until) - Date.parse(r.From)) / 86400000;
    return {
      Issuer: r.Issuer || "Unknown",
      "Public key":
        [r.PublicKeyAlgorithm, r.Curve].filter(Boolean).join(" · ") ||
        "Unknown",
      Signature: r.Algorithm || "Unknown",
      "Entry type": r.Kind || "Unknown",
      Lifetime:
        !Number.isFinite(days) || days < 0
          ? "Unknown"
          : days <= 30
            ? "≤ 30 days"
            : days <= 90
              ? "31–90 days"
              : days <= 180
                ? "91–180 days"
                : days <= 365
                  ? "181–365 days"
                  : "Over one year",
      "Wildcard names": !r.Serial
        ? "Unknown"
        : r.Names?.some((n) => n.startsWith("*."))
          ? "Wildcard"
          : "No wildcard",
    };
  }
  function estimates(pop) {
    const current = report?.scope === scopeKey() ? report : null;
    const set = current?.rows || [];
    const categories = set.length
      ? [
          "Issuer",
          "Entry type",
          "Public key",
          "Signature",
          "Lifetime",
          "Wildcard names",
        ]
      : [];
    const groups = categories.map((key) => {
      const counts = new Map();
      for (const row of set)
        counts.set(row[key], (counts.get(row[key]) || 0) + 1);
      const sorted = [...counts].sort((a, b) => b[1] - a[1]);
      return `<section><h3>${key}${sorted.length > 6 ? " · Top 6" : ""}</h3>
        <div class="intervalRow intervalHead"><span>Category</span><span>Share</span><span>95% interval</span></div>
        ${sorted
          .slice(0, 6)
          .map(([label, n]) => {
            const [lo, hi] = ctInterval(n, set.length),
              share = n / set.length;
            const short =
              key === "Issuer"
                ? label.match(/^CN=([^,\\]+)(?:,|$)/)?.[1] || label
                : label;
            return `<div class="intervalRow" title="${esc(label)} · ${n} of ${set.length}">
           <span>${esc(short)}</span><b>${pct(share)}</b><small>${pct(lo)}–${pct(hi)}</small>
           <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
             <path d="M0 5H100" stroke="var(--line)" stroke-width="2"/>
             <path d="M${lo * 100} 5H${hi * 100}" stroke="var(--blue)" stroke-width="5" opacity=".38"/>
             <path d="M${share * 100} 1v8" stroke="var(--blue)" stroke-width="2" vector-effect="non-scaling-stroke"/>
           </svg></div>`;
          })
          .join("")}</section>`;
    });
    return `<div class="measureHeader"><h2>Random sample</h2><button data-measure="sample" ${pop.total ? "" : "disabled"}>${current ? "Resample" : "Sample"} 100 entries</button></div>
      <p>${pop.total ? "100 random draws across measured logs · Complete static tiles only" : "Refresh sizes in Observed to include available logs."}</p>
      ${metrics([
        ["Eligible positions", fmt(pop.total)],
        ["Eligible logs", pop.ranges.length + " / " + scope.length],
        ["Responses", current ? set.length + " / " + current.attempts : "—"],
        ["Logs sampled", current ? current.logs.size : "—"],
      ])}
      ${current ? `<p>Sampled ${stamp(current.at)} · ${fmt(current.total)} positions at draw time</p>` : ""}
      ${
        set.length
          ? `<p>Share of responding entries · 95% Wilson intervals${set.length < current.attempts ? " · Missing responses may bias estimates" : ""}</p><div class="estimateGrid">${groups.join("")}</div>`
          : pop.total
            ? operatorShares(
                pop.ranges.map((r) => ({ log: r.log, size: r.length })),
                pop.total,
                "Eligible positions by operator",
              )
            : ""
      }`;
  }
  function scopeKey() {
    return JSON.stringify(scope.map((l) => l.raw.log_id).sort());
  }
  function draw() {
    const active = panel.querySelector("#sizeFilter:focus");
    const caret = active?.selectionStart;
    const expanded = new Set(
      Array.from(panel.querySelectorAll("details[open]"), (d) => d.dataset.id),
    );
    const rows = observations(),
      known = rows.filter((r) => r.size != null);
    panel.innerHTML = `<div class="analysisBody measures">${notice ? `<p class="measureNotice" role="status">${esc(notice)}</p>` : ""}${!scope.length ? "<p>No logs match these filters.</p>" : mode === "observed" ? observed(rows, known) : estimates(ctPopulation(known))}</div>`;
    if (active) {
      const input = panel.querySelector("#sizeFilter");
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(caret, caret);
    }
    for (const d of panel.querySelectorAll("details"))
      d.open = expanded.has(d.dataset.id);
  }
  async function head(log, signal) {
    const tiled = log.kind === "Static CT";
    const url = "/ct-api/head/" + encodeURIComponent(log.raw.name);
    const res = await ctFetch(url, {
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!res.ok)
      throw Error(
        res.status === 429 ? "429" : (await res.text()).slice(0, 100),
      );
    const raw = await res.text();
    const size = tiled
      ? Number(raw.match(/^[^\n]+\n(\d+)\n/)?.[1])
      : JSON.parse(raw).tree_size;
    const result = { size, at: Date.now() };
    if (!valid(result)) throw Error("Invalid size");
    return result;
  }
  // Serialize manual work and leave at least two seconds per operator.
  const next = new Map();
  let globalNext = 0;
  async function run(sampling) {
    if (job) return;
    const rows = observations();
    const pop = ctPopulation(rows.filter((r) => r.size != null));
    if (sampling && !pop.total) return;
    const requests = sampling
      ? Array.from({ length: 100 }, () => ctDraw(pop))
      : rows.filter(readable);
    const result = {
      scope: scopeKey(),
      at: Date.now(),
      total: pop.total,
      attempts: 0,
      logs: new Set(),
      rows: [],
    };
    const heads = Object.create(null);
    const controller = (job = new AbortController()),
      signal = controller.signal;
    panel.innerHTML = `<div class="analysisBody measures"><div class="measureHeader"><h2>${sampling ? "Sampling entries" : "Refreshing sizes"}</h2><button data-measure="stop">Stop</button></div><p role="status" id="measureProgress"></p><progress id="measureMeter" value="0" max="${requests.length}"></progress></div>`;
    let failed = 0,
      limited = false,
      consecutive = 0;
    for (const { log, index } of requests) {
      const id = log.raw.log_id;
      $("measureProgress").textContent =
        result.attempts + " / " + requests.length + " · " + log.op;
      const delay = Math.max(globalNext, next.get(log.op) || 0) - Date.now();
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      if (signal.aborted) break;
      globalNext = Date.now() + 500;
      next.set(log.op, Date.now() + 2000);
      try {
        if (sampling) {
          const [entry] = await requestEntries(
            log,
            index,
            1,
            null,
            undefined,
            signal,
          );
          if (entry.Index !== index) throw Error("Unexpected entry");
          result.rows.push(describe(entry));
          result.logs.add(id);
        } else heads[id] = await head(log, signal);
        consecutive = 0;
      } catch (error) {
        if (error instanceof VerificationRequired) controller.abort();
        if (signal.aborted) break;
        failed++;
        consecutive++;
        if (/\b429\b/.test(error.message)) limited = true;
      }
      if (signal.aborted) break;
      $("measureMeter").value = ++result.attempts;
      if (limited || consecutive >= 5) break;
    }
    if (job !== controller) return;
    if (sampling && result.attempts) report = result;
    if (!sampling) ingest(heads);
    job = null;
    notice =
      (limited
        ? "Rate limited. "
        : consecutive >= 5
          ? "Stopped after five consecutive errors. "
          : signal.aborted
            ? "Stopped. "
            : "") +
      (result.attempts - failed) +
      " of " +
      result.attempts +
      " requests succeeded." +
      (failed && !sampling ? " Previous measurements retained." : "");
    draw();
  }
  panel.addEventListener("click", (event) => {
    const control = event.target.closest("[data-measure],[data-sort]");
    const sort = control?.dataset.sort;
    if (sort) {
      direction = order === sort ? -direction : sort === "name" ? 1 : -1;
      order = sort;
      updateTable();
      panel
        .querySelector('[data-sort="' + sort + '"]')
        ?.focus({ preventScroll: true });
      return;
    }
    const command = control?.dataset.measure;
    if (command === "stop") job?.abort();
    if (command === "refresh" || command === "sample")
      return run(command === "sample");
  });
  return { show, close, ingest };
})();
