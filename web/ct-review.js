"use strict";

// A signature and an inclusion proof answer different questions. Operator
// diversity and retirement are evaluated only for authenticated timestamps.
function embeddedPolicy(browser, certificate, results, directory, now = Date.now()) {
  const apple = browser === "Apple";
  const lifetime = Date.parse(certificate.Until) - Date.parse(certificate.From) + (apple ? 1000 : 0);
  const days = Math.max(1, Math.ceil(lifetime / 86400000));
  const required = days <= 180 ? 2 : 3;
  const cap = apple ? required - 1 : Infinity;
  const unknown = (reason) => ({ verdict: "Inconclusive", reason, rows: [] });
  if (!Number.isFinite(days) || lifetime < 0 || (apple && days > 398))
    return unknown("Certificate lifetime outside the supported policy table.");
  if (!directory?.operators?.length && results.length)
    return unknown("The browser’s log list is unavailable.");
  const logs = new Map();
  for (const op of directory?.operators || []) {
    for (const log of [...(op.logs || []), ...(op.tiled_logs || [])])
      logs.set(log.log_id, { log, operator: op.name });
  }
  const verified = (r) =>
    r.SCTStatus === "verified" && Number.isSafeInteger(r.SCTTime) && r.SCTTime >= 0 && r.SCTTime <= now;
  const earliest = Math.min(...results.filter(verified).map((r) => r.SCTTime));
  const operators = new Map(),
    counted = new Set();
  let current = false,
    incomplete = false;
  const rows = results.map((r) => {
    const { log, operator } = logs.get(r.LogID) || {};
    const name = log?.description || r.LogID;
    const skip = (reason, uncertain = false) => {
      incomplete ||= uncertain;
      return { name, reason };
    };
    if (r.SCTStatus === "invalid") return skip("Invalid signature");
    if (!log) return skip("Log missing from list", true);
    const state = Object.keys(log.state || {})[0];
    const active = ["qualified", "usable", "readonly"].includes(state);
    if (!active && state !== "retired")
      return skip(
        state === "rejected" || state === "pending" ? "Log ineligible" : "Unknown log state",
        !["rejected", "pending"].includes(state),
      );
    if (!verified(r))
      return skip(r.SCTTime > now ? "Future timestamp" : "Signature unresolved", !(r.SCTTime > now));
    if (!active) {
      const retirement = Date.parse(log.state.retired.timestamp);
      if (!Number.isFinite(retirement)) return skip("Unknown retirement date", true);
      if ((apple ? r.SCTTime : earliest) >= retirement) return skip("After retirement");
    }
    if (counted.has(r.LogID)) return skip("Duplicate log");
    const previous = apple
      ? []
      : [...(log.previous_operators || [])].sort(
          (a, b) => Date.parse(a.end_time) - Date.parse(b.end_time),
        );
    const owner = previous.find((p) => r.SCTTime < Date.parse(p.end_time))?.name || operator;
    if (!owner) return skip("Unknown operator", true);
    current ||= active;
    counted.add(r.LogID);
    const count = operators.get(owner) || 0;
    operators.set(owner, count + 1);
    return {
      name,
      reason:
        owner + (count >= cap ? " · Operator cap" : active ? " · Current" : " · Before retirement"),
    };
  });
  const credit = [...operators.values()].reduce((sum, n) => sum + Math.min(cap, n), 0);
  const meets = current && credit >= required && operators.size >= 2;
  return {
    verdict: meets ? "Meets requirements" : incomplete ? "Inconclusive" : "Falls short",
    days,
    required,
    credit,
    current,
    operators: operators.size,
    rows,
    reason: !results.length
      ? "No embedded timestamps."
      : incomplete && !meets
        ? "Some timestamps could not be evaluated."
        : !current
          ? "At least one eligible current log is required."
          : operators.size < 2
            ? "Two independent operators are required."
            : credit < required
              ? "Too few distinct eligible logs."
              : "",
  };
}

function policyMarkup(browser, result, version) {
  const apple = browser === "Apple";
  const link = apple
    ? "https://github.com/apple/apple-root-program/blob/main/ct/ct-policy.md"
    : "https://googlechrome.github.io/CertificateTransparency/ct_policy.html";
  const { days, credit, required, operators, current, verdict, reason, rows } = result;
  return `<article class="policyReport">
    <h4>${browser}<span>${verdict}</span></h4>
    ${days == null ? "" : `<p>${credit} of ${required} required logs · ${operators} ${operators === 1 ? "operator" : "operators"}</p>`}
    ${reason ? `<p>${reason}</p>` : ""}
    <details>
      <summary>Policy details</summary>
      ${days == null ? "" : `<p>${days}-day lifetime · ${current ? "Current log present" : "No confirmed current log"}${apple ? " · Up to " + (required - 1) + " per operator" : ""}</p>`}
      ${rows.length ? `<dl>${rows
        .map((row) => `<dt>${esc(row.name)}</dt><dd>${esc(row.reason)}</dd>`)
        .join("")}</dl>` : ""}
      <small><a href="${link}" target="_blank" rel="noreferrer">${browser} policy${apple ? " 1.1" : ""} ↗</a> · ${esc(version)}</small>
    </details>
  </article>`;
}

const recentIssues = new Map();
function issueFromCertificate(cert, issuance) {
  return {
    Names: cert.DNS || [],
    OtherNames: [
      ...(cert.IP || []).map((x) => "IP: " + x),
      ...(cert.Email || []).map((x) => "Email: " + x),
      ...(cert.URI || []).map((x) => "URI: " + x),
    ],
    Issuer: cert.Issuer.DistinguishedName || cert.Issuer.CommonName,
    PublicKeyHash: cert.PublicKeyHash,
    Fingerprint: cert.Fingerprint,
    IssuanceHash: issuance,
    From: cert.From,
    Until: cert.Until,
    Serial: cert.Serial,
  };
}
const issueID = (row) => row.IssuanceHash || row.Fingerprint;
const normalizeDNS = (value) => value.toLowerCase().replace(/\.$/, "");
function issuanceChanges(newer, older) {
  // Legacy rows had DNS names only. Missing metadata is not a removal.
  const full = !!(newer.PublicKeyHash && older.PublicKeyHash);
  const names = (row) =>
    new Set([...(row.Names || []).map(normalizeDNS), ...(full ? row.OtherNames || [] : [])]);
  const a = names(newer),
    b = names(older);
  return {
    full,
    key: !full
      ? "Key unknown"
      : newer.PublicKeyHash === older.PublicKeyHash
        ? "Key reused"
        : "Key rotated",
    issuer:
      !newer.Issuer || !older.Issuer
        ? "Issuer unknown"
        : newer.Issuer === older.Issuer
          ? "Same issuer"
          : "Issuer changed",
    added: [...a].filter((n) => !b.has(n)),
    removed: [...b].filter((n) => !a.has(n)),
    extended: Date.parse(newer.Until) > Date.parse(older.Until),
  };
}

async function issueHistory(anchor, dns, index, signal) {
  const found = new Map();
  function include(row) {
    const id = issueID(row);
    if (
      !id ||
      !Number.isFinite(Date.parse(row.From)) ||
      !row.Names?.some((n) => normalizeDNS(n) === dns)
    )
      return;
    const old = found.get(id);
    if (!old || (!old.PublicKeyHash && row.PublicKeyHash)) found.set(id, row);
  }
  include(anchor);
  for (const row of recentIssues.values()) include(row);
  let unavailable = false;
  try {
    for await (const batch of index.batches()) {
      if (signal.aborted) return;
      batch.forEach(include);
    }
  } catch {
    unavailable = true;
  }
  return {
    unavailable,
    rows: [...found.values()].sort((a, b) => Date.parse(b.From) - Date.parse(a.From)),
  };
}

function timelineEvent(title, caption, details, state = "") {
  return `<li data-state="${state}">
    <span class="sightingRail" aria-hidden="true"><span></span></span>
    <details><summary><span>${title}</span><small>${caption}</small></summary>
      <dl>${details}</dl>
    </details></li>`;
}

function timelineDate(value, showTime) {
  const time = new Date(value);
  if (!Number.isFinite(time.getTime())) return "Time unavailable";
  return esc(date(value)) + (showTime ? " · " + time.toISOString().slice(11, 19) + " UTC" : "");
}

function historyMarkup({ rows, unavailable }, selected) {
  const item = (row, i) => {
    const prior = rows[i + 1];
    const peers = [rows[i - 1], prior].filter(Boolean);
    const repeated = peers.some((p) => date(p.From) === date(row.From));
    const tied = peers.some((p) => Date.parse(p.From) === Date.parse(row.From));
    const current = issueID(row) === selected;
    const change = prior && !tied && issuanceChanges(row, prior);
    const list = (label, values) =>
      values.length ? `<dt>${label}</dt><dd>${values.map(esc).join("<br>")}</dd>` : "";
    const changes = [];
    let comparison = "";
    if (change) {
      if (change.extended) changes.push("Possible renewal");
      if (change.issuer === "Issuer changed") changes.push(change.issuer);
      if (change.key === "Key rotated") changes.push(change.key);
      const count = (n) => n + (n === 1 ? " name" : " names");
      if (change.added.length) changes.push(count(change.added.length) + " added");
      if (change.removed.length) changes.push(count(change.removed.length) + " removed");
      if (!changes.length) changes.push("New issuance");
      comparison = `<dt>Compared with</dt><dd>${timelineDate(prior.From, repeated)}</dd>
        <dt>Signing CA</dt><dd>${change.issuer}</dd>
        <dt>Public key</dt><dd>${change.key}</dd>
        ${change.added.length || change.removed.length
          ? list("Added", change.added) + list("Removed", change.removed)
          : "<dt>Names</dt><dd>" + (change.full ? "Same names" : "Same DNS names") + "</dd>"}
        ${change.extended ? "<dt>Expiry</dt><dd>Extended from " + esc(date(prior.Until)) + "</dd>" : ""}`;
    } else {
      changes.push(tied ? "Same validity start" : "Earliest observed");
    }
    return timelineEvent(
      timelineDate(row.From, repeated) + (current ? ' <em>Selected</em>' : ""),
      changes.join(" · "),
      `<dt>Issuer</dt><dd>${esc(row.Issuer || "Unknown")}</dd>
       <dt>Valid until</dt><dd>${esc(date(row.Until))}</dd>${comparison}
       <dt>Serial</dt><dd>${esc(row.Serial || "Unknown")}</dd>
       <dt>Key SHA-256</dt><dd>${esc(row.PublicKeyHash || "Unavailable")}</dd>`,
      current ? "selected" : "",
    );
  };
  const start = Math.max(0, rows.findIndex((r) => issueID(r) === selected) - 48);
  const visible = rows.slice(start, start + 50);
  const count = rows.length > 50 ? `${start + 1}–${start + visible.length} of ${rows.length}` : rows.length;
  return `<p class="timelineCount">${count} ${rows.length === 1 ? "issuance" : "issuances"} · By validity start</p>
    <ol class="reviewTimeline" aria-label="Issuances, newest first">${visible.map((row, i) => item(row, start + i)).join("")}</ol>
    <p>${unavailable ? "Local index unavailable. Results may be incomplete." : "Partial history from indexed entries and recent lookups in this tab."}</p>
    ${rows.length < 2 ? "<p>Locate another certificate for this name to compare it here.</p>" : ""}`;
}

function proofSummary(count, linked) {
  return `<strong class="proofHeadline">${count} verified ${count === 1 ? "inclusion" : "inclusions"}</strong>
    <p>${linked
      ? "Each proof links an embedded timestamp on this certificate to a logged entry."
      : "These proofs establish log inclusion only. No certificate is bound to this bundle."}
    Inclusion alone doesn’t establish trust or current validity.</p>`;
}

function proofTimeline(positions) {
  const events = [...positions].sort((a, b) => a.Timestamp - b.Timestamp).map((p) =>
    timelineEvent(esc(p.Log), timelineDate(p.Timestamp, true),
      `<dt>Entry</dt><dd>#${p.Index.toLocaleString()}</dd>
       <dt>Tree size</dt><dd>${p.Size?.toLocaleString() ?? "Unknown"}</dd>
       <dt>Root hash</dt><dd>${esc(String(p.Root || "Unavailable"))}</dd>`, "verified"));
  return `<p class="timelineCount">Signed tree snapshots</p>
    <ol class="reviewTimeline" aria-label="Verified log snapshots, oldest first">${events.join("")}</ol>`;
}

// Export only evidence verified in this lookup. Never include an issuer upload,
// request trace, browser token, or unrelated index matches.
function evidenceBundle(data) {
  const proofs = new Map();
  for (const { LogID, Proof, Entry } of data.Results || []) {
    if (!Proof || !Entry?.Leaf) continue;
    proofs.set(LogID + ":" + Proof.Index, { LogID, LeafInput: Entry.Leaf, Proof });
  }
  if (!proofs.size) return null;
  const bundle = { Format: "ct-explorer/v1", Proofs: [...proofs.values()] };
  if (data.CertificateDER) {
    bundle.CertificateDER = data.CertificateDER;
    bundle.Fingerprint = data.Fingerprint;
  }
  return bundle;
}

function lookupReview() {
  let active, replay;
  const views = ["certDetails", "issueHistory", "browserPolicy", "proofExport"];
  const loaders = new Map();
  function select(view) {
    for (const id of views) {
      $(id).hidden = id !== view;
      $(id + "Tab").setAttribute("aria-pressed", String(id === view));
    }
    // Analysis always describes the leaf, even when Details shows its issuer.
    $("certificateTitle").textContent = view === "certDetails"
      ? "Certificate details" : $("lookupSubject").textContent || "Certificate";
    const load = loaders.get(view);
    loaders.delete(view);
    return load?.();
  }
  for (const id of views) $(id + "Tab").onclick = () => select(id);

  function reset() {
    active?.abort();
    replay?.abort();
    loaders.clear();
    $("certificateTabs").hidden = true;
    for (const id of views) {
      $(id + "Tab").hidden = id !== "certDetails";
      $(id).scrollTop = 0;
    }
    select("certDetails");
    $("retryPolicy").onclick = null;
    $("retryPolicy").hidden = $("policyCheck").hidden = true;
    $("saveProofs").onclick = null;
    $("historyName").onchange = null;
    $("historyName").innerHTML = $("historyRows").innerHTML = $("policyRows").innerHTML = "";
    $("evidenceResult").textContent = "";
    $("proofScope").textContent = $("proofTimeline").textContent = "";
    $("evidenceFile").value = "";
  }

  function show(data, hashMode, hostname, directory = []) {
    active = new AbortController();
    const signal = active.signal;
    const cert = data.Certificates?.[0];
    if (cert?.DNS?.length && cert.Fingerprint) {
      const anchor = issueFromCertificate(
        cert,
        data.IssuanceHash || data.Results?.[0]?.Entry?.IssuanceHash,
      );
      if (!hashMode) {
        recentIssues.set(issueID(anchor), anchor);
        if (recentIssues.size > 64) recentIssues.delete(recentIssues.keys().next().value);
      }
      const names = [...new Set(cert.DNS.map(normalizeDNS))];
      const host = normalizeDNS(hostname || "");
      const preferred = names.includes(host)
        ? host
        : names.find((n) => n.startsWith("*.") && host.replace(/^[^.]+/, "*") === n);
      const picker = $("historyName");
      picker.innerHTML = names.map((n) => `<option>${esc(n)}</option>`).join("");
      picker.value = preferred || names[0];
      $("issueHistoryTab").hidden = false;
      let scan;
      picker.onchange = async () => {
        scan?.abort();
        scan = new AbortController();
        const stop = AbortSignal.any([signal, scan.signal]);
        $("historyRows").textContent = "Checking the local index…";
        const result = await issueHistory(anchor, picker.value, ctIndex, stop);
        if (!stop.aborted && result) $("historyRows").innerHTML = historyMarkup(result, issueID(anchor));
      };
      loaders.set("issueHistory", picker.onchange);
    }
    if (!hashMode && cert && Array.isArray(data.Results)) {
      $("browserPolicyTab").hidden = false;
      const checkPolicy = async () => {
        $("retryPolicy").hidden = $("policyCheck").hidden = true;
        let failed = false, challenged = false;
        $("policyRows").textContent = "Checking Chrome and Apple log lists…";
        const reports = await Promise.all(
          ["Chrome", "Apple"].map(async (browser) => {
            const apple = browser === "Apple";
            let directory,
              version = "List unavailable",
              fallback = false;
            try {
              const res = await ctFetch(apple ? "/ct-api/apple-list" : "/ct-api/list", {
                signal,
                cache: "no-store",
              });
              if (!res.ok) throw Error();
              const list = await res.json();
              if (!list.operators?.length) throw Error();
              directory = list;
              version = "Log list " + (apple ? list.assetVersionV2 || list.assetVersion : list.version);
            } catch (error) {
              failed = true;
              if (typeof VerificationRequired !== "undefined" && error instanceof VerificationRequired)
                challenged = true;
              if (!apple) {
                directory = ctSnapshot;
                fallback = true;
                version = "Bundled snapshot · " + date(ctSnapshot.log_list_timestamp);
              }
            }
            const result = embeddedPolicy(browser, cert, data.Results, directory);
            if (fallback && data.Results.length) {
              result.verdict = "Inconclusive";
              result.reason = "Live list unavailable. Counts use the packaged snapshot.";
            }
            return policyMarkup(browser, result, version);
          }),
        );
        if (signal.aborted) return;
        $("policyRows").innerHTML = reports.join("");
        $("retryPolicy").hidden = !failed;
        $("policyCheck").hidden = !challenged;
      };
      $("retryPolicy").onclick = checkPolicy;
      loaders.set("browserPolicy", checkPolicy);
    }
    const bundle = evidenceBundle(data);
    $("proofExportTab").hidden = !bundle;
    $("certDetailsTab").hidden = !cert && !$("websiteChain").innerHTML;
    const available = views.filter((id) => !$(id + "Tab").hidden);
    $("certificateTabs").hidden = available.length < 2;
    if (available.length) select(available[0]);
    if (!bundle) return;
    $("inspectCertificate").hidden = false;
    const unresolved = data.Results.filter((r) => !r.Proof || !r.Entry?.Leaf).length;
    $("proofScope").innerHTML = proofSummary(bundle.Proofs.length, bundle.CertificateDER) +
      (unresolved ? `<p>${unresolved} unresolved ${unresolved === 1 ? "result" : "results"} excluded.</p>` : "");
    $("proofTimeline").innerHTML = proofTimeline(bundle.Proofs.map(({ LogID, Proof }) => ({
      ...Proof,
      Log: directory.find((log) => log.raw.log_id === LogID)?.raw.description || LogID,
    })));
    $("saveProofs").onclick = () => {
      const file = new Blob([JSON.stringify(bundle)], { type: "application/json" });
      if (file.size > 8 << 20) {
        $("proofScope").textContent = "Bundle exceeds the 8 MiB verification limit.";
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = "ct-evidence.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    };
  }

  $("openEvidence").onclick = () => $("evidenceFile").click();
  $("evidenceFile").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    replay?.abort();
    replay = new AbortController();
    const signal = replay.signal,
      output = $("evidenceResult");
    output.textContent = "Checking signatures and audit paths…";
    try {
      if (file.size > 8 << 20) throw Error("Choose a bundle up to 8 MiB.");
      const text = await file.text();
      if (signal.aborted) return;
      if (text.includes("PRIVATE KEY-----") || JSON.parse(text)?.Format !== "ct-explorer/v1")
        throw Error("Choose a public CT Explorer evidence bundle.");
      const response = await ctFetch("/ct-api/evidence", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: text,
      });
      if (!response.ok)
        throw Error(
          response.status === 400
            ? await response.text()
            : "Verification unavailable. Try the offline command.",
        );
      const result = await response.json();
      if (signal.aborted) return;
      output.innerHTML = proofSummary(result.Verified.length, result.Fingerprint) +
        proofTimeline(result.Verified) +
        (result.Fingerprint ? `<details><summary>Certificate SHA-256</summary><code>${esc(result.Fingerprint)}</code></details>` : "");
    } catch (error) {
      if (!signal.aborted)
        output.textContent = error instanceof SyntaxError ? "Invalid JSON bundle." : error.message;
    }
  };
  return { reset, show };
}
