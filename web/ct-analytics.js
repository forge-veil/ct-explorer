"use strict";

const analyticsView = (() => {
  let mode = "observed";
  const sources = ["observed", "estimated", "indexed"];
  for (const id of sources)
    $(id).onclick = () => {
      mode = id;
      return open(scope);
    };
  const panel = $("analyticsPanel");
  const number = (n) => n.toLocaleString("en-US");
  const fields = {
    log: "Log",
    expiry: "Certificate expiry",
    issuer: "Issuers",
    key: "Public keys",
    signature: "Signature algorithms",
    kind: "Entry types",
  };
  const pageSize = 20;
  let scope = [],
    sample = [],
    actions = [],
    generation = 0,
    timer,
    inspecting = false,
    dirty = false;

  function close() {
    ctMeasures.close();
    generation++;
    clearTimeout(timer);
    timer = null;
    inspecting = dirty = false;
    sample = [];
    actions = [];
    scope = [];
    panel.innerHTML = "";
  }
  function action(fn) {
    return 'data-chart="' + (actions.push(fn) - 1) + '"';
  }
  panel.onclick = (event) => {
    const button = event.target.closest("[data-chart]");
    if (button) return actions[button.dataset.chart]?.();
  };
  function changed(cleared = false) {
    if (analyzing && issuerMode) return issuerView.changed(cleared);
    if (!analyzing || mode !== "indexed") return;
    if (cleared) return open(scope);
    dirty = true;
    if (inspecting || timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (analyzing && !inspecting && dirty) open(scope, true);
    }, 1500);
  }
  function distribution(rows, key) {
    const map = new Map();
    for (const row of rows) map.set(row[key], (map.get(row[key]) || 0) + 1);
    return [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  function inspect(key, value, label, page = 0) {
    inspecting = true;
    actions = [];
    const rows = sample.filter((r) => r[key] === value);
    const start = page * pageSize;
    function jump(r) {
      analyzing = false;
      chosen = r.log.raw.name;
      render();
      $("entryFilter").value = "";
      $("entryFilter").oninput();
      const read = $("numbers").go(r.index);
      revealDetail();
      return read;
    }
    panel.innerHTML = `<div class="analysisBody">
      <button class="analysisBack" ${action(() => (dirty ? open(scope) : overview()))}>${ctGlyph("prev", 14)} Analytics</button>
      <h2 tabindex="-1">${esc(label)}</h2><p>${esc(fields[key])} · ${number(rows.length)} indexed entries</p>
      <div class="analysisList">${rows
        .slice(start, start + pageSize)
        .map(
          (r) =>
            `<button ${action(() => jump(r))}><strong>${esc(r.name)}</strong><span>${esc(r.log.raw.description)} · #${number(r.index)}</span>${ctGlyph("next", 14)}</button>`,
        )
        .join("")}</div>
      <div class="analysisPages"><button ${action(() => inspect(key, value, label, page - 1))} ${page ? "" : "disabled"}>Previous</button>
      <span>${number(start + 1)}–${number(Math.min(rows.length, start + pageSize))} of ${number(rows.length)}</span>
      <button ${action(() => inspect(key, value, label, page + 1))} ${start + pageSize >= rows.length ? "disabled" : ""}>Next</button></div></div>`;
    panel.scrollTop = 0;
    panel.querySelector("h2")?.focus();
  }
  function meter(n, max, part = n) {
    return `<svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="${(100 * n) / max}" height="8" fill="var(--chartSecond)"/><rect width="${(100 * part) / max}" height="8" fill="var(--blue)"/></svg>`;
  }
  function logCoverage() {
    const totals = new Map(scope.map((l) => [l, 0]));
    for (const r of sample) totals.set(r.log, totals.get(r.log) + 1);
    const ordered = [...totals].sort((a, b) => b[1] - a[1]);
    return `<section><h3>Indexed entries by log</h3>${ordered
      .map(([log, n]) => {
        const label = log.raw.description;
        return `<button class="analysisBar" title="${esc(label)}" ${n ? action(() => inspect("log", log, label)) : "disabled"}>
        <span>${esc(label.startsWith(op + " ") ? label.slice(op.length + 1) : label)}</span>${meter(n, ordered[0][1] || 1)}<b>${number(n)}</b></button>`;
      })
      .join("")}</section>`;
  }
  function directory() {
    const groups = distribution(scope, "op");
    const bars = op
      ? []
      : groups.map(([name, n]) => {
          const tiled = scope.filter(
            (l) => l.op === name && l.kind === "Static CT",
          ).length;
          const hint =
            name + " · " + tiled + " Static CT · " + (n - tiled) + " RFC 6962";
          return `<button class="analysisBar" title="${esc(hint)}" aria-label="${esc(hint)}" ${action(
            () => {
              op = name;
              return render();
            },
          )}>
        <span>${esc(name)}</span>${meter(n, groups[0][1], tiled)}<b>${n}</b></button>`;
        });
    const tiled = scope.filter((l) => l.kind === "Static CT").length;
    return `<section><h3>${op ? "Log APIs" : "Logs by operator"}</h3><p class="apiKey">Static CT · ${tiled}<span>RFC 6962 · ${scope.length - tiled}</span></p>${op ? `<div class="apiTotal">${meter(scope.length, scope.length, tiled)}</div>` : bars.join("")}</section>`;
  }
  function breakdown(key) {
    const groups = distribution(sample, key);
    const content = groups.slice(0, 6).map(([value, n]) => {
      const label =
        key === "issuer"
          ? value.match(/^CN=([^,\\]+)(?:,|$)/)?.[1] || value
          : value;
      return `<button class="analysisBar" title="${esc(value)}" ${action(() => inspect(key, value, value))}>
        <span>${esc(label)}</span>${meter(n, groups[0][1])}<b>${number(n)}</b></button>`;
    });
    return `<section><h3>${groups.length > 6 ? "Top 6 " + fields[key].toLowerCase() : fields[key]}</h3>${content.join("")}</section>`;
  }
  const monthFormat = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  function expiryChart() {
    const months = distribution(sample, "expiry")
      .filter(([k]) => k !== "Unknown")
      .sort(([a], [b]) => a.localeCompare(b));
    if (!months.length) return "";
    const max = Math.max(...months.map(([, n]) => n));
    return `<section class="expiryChart"><h3>Certificate expiry <small>By month, UTC</small></h3>
      <div class="monthBars">${months
        .map(([month, n]) => {
          const label = monthFormat.format(new Date(month + "-01T00:00:00Z"));
          const h = (100 * n) / max;
          return `<button title="${label} · ${number(n)} entries" ${action(() => inspect("expiry", month, label))}>
          <strong>${number(n)}</strong><svg viewBox="0 0 40 100" preserveAspectRatio="none" aria-hidden="true"><rect y="${100 - h}" width="40" height="${h}" rx="3" fill="currentColor"/></svg><span>${label}</span></button>`;
        })
        .join("")}</div></section>`;
  }
  function overview(error = "", preserve = false) {
    const scroll = preserve ? panel.scrollTop : 0;
    const chartScroll = preserve
      ? panel.querySelector(".monthBars")?.scrollLeft
      : 0;
    const focused = preserve
      ? panel.querySelector("button:focus")?.dataset.chart
      : null;
    inspecting = false;
    actions = [];
    const covered = new Set(sample.map((r) => r.log)).size;
    const metrics = [
      ["Indexed entries", error ? "—" : number(sample.length)],
      ["Logs with entries", error ? "—" : covered + " / " + scope.length],
      ["Logs", number(scope.length)],
      ["Operators", number(new Set(scope.map((l) => l.op)).size)],
    ];
    panel.innerHTML = `<div class="analysisBody indexedAnalysis">
      ${
        op
          ? `<button class="analysisBack" ${action(() => {
              op = "";
              return render();
            })}>${ctGlyph("prev", 14)} All operators</button>`
          : ""
      }
      <h2>Local index</h2>
      <p class="sampleNote" role="status">${esc(op || "All operators")} · ${error || (sample.length ? "One entry per log position" : "No indexed entries for these filters.")}</p>
      <div class="analysisStats">${metrics.map(([label, value]) => `<div><small>${label}</small><strong>${value}</strong></div>`).join("")}</div>
      ${
        scope.length
          ? `<div class="analysisGrid">
      <div class="indexCoverage">${directory()}${op && !error ? logCoverage() : ""}</div>
      ${sample.length ? expiryChart() + '<div class="analysisSample">' + breakdown("kind") + breakdown("issuer") + breakdown("key") + breakdown("signature") + "</div>" : ""}
      </div>`
          : `<p>No logs match these filters.</p>`
      }
      </div>`;
    panel.scrollTop = scroll;
    const chart = panel.querySelector(".monthBars");
    if (chart && chartScroll) chart.scrollLeft = chartScroll;
    if (focused != null)
      panel
        .querySelector('[data-chart="' + focused + '"]')
        ?.focus({ preventScroll: true });
  }
  async function open(visible, preserve = false) {
    if (!preserve) {
      close();
      scope = visible;
      for (const id of sources)
        $(id).setAttribute("aria-pressed", String(mode === id));
      if (mode !== "indexed") return ctMeasures.show(mode, visible);
    }
    const token = ++generation;
    dirty = false;
    inspecting = false;
    scope = visible;
    const byID = new Map(scope.map((l) => [l.raw.log_id, l]));
    const rows = [];
    if (!preserve) {
      sample = [];
      overview(scope.length ? "Reading the local index…" : "");
    }
    try {
      if (scope.length)
        for await (const batch of ctIndex.batches()) {
          if (token !== generation) return;
          if (inspecting) {
            dirty = true;
            return;
          }
          for (const r of batch) {
            const log = byID.get(r.log);
            if (!log) continue;
            const end = Date.parse(r.Until);
            rows.push({
              log,
              index: r.Index,
              name: r.Names?.[0] || r.Subject || r.Kind || "Unknown",
              issuer: r.Issuer || "Unknown",
              kind: r.Kind || "Unknown",
              signature: r.Algorithm || "Unknown",
              key:
                [r.PublicKeyAlgorithm, r.Curve].filter(Boolean).join(" · ") ||
                "Unknown",
              expiry: Number.isFinite(end)
                ? new Date(end).toISOString().slice(0, 7)
                : "Unknown",
            });
          }
        }
    } catch {
      if (token === generation && !inspecting) {
        sample = [];
        overview("Local index unavailable.");
      }
      return;
    }
    if (token !== generation || inspecting) return;
    sample = rows;
    overview("", preserve);
  }
  return { open, close, changed };
})();
