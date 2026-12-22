"use strict";

// The directory names individual logs. Derive folders only for recognizable year suffixes.
function logParts(operator, description) {
  const short = description.startsWith(operator + " ")
    ? description.slice(operator.length + 1)
    : description;
  const match = /^(.+?)(20\d\d)(h[12])?([ab])?$/i.exec(short);
  if (!match) return { family: "", shard: short };
  return {
    family: match[1].trim(),
    shard: [match[2], match[3]?.toUpperCase(), match[4]?.toUpperCase()]
      .filter(Boolean)
      .join(" "),
  };
}

function visibleLogRows() {
  return [...$("rows").querySelectorAll(".row")];
}
function pathFor(l, n) {
  const path = $("path");
  if (!l) {
    path.innerHTML = "";
    return;
  }
  const crumbs = [
    ["all", "All Logs"],
    ["operator", l.op],
  ];
  if (l.family) crumbs.push(["family", l.family]);
  crumbs.push(["log", l.shard]);
  if (n !== undefined) crumbs.push(["entry", "#" + n.toLocaleString("en-US")]);
  path.innerHTML = crumbs
    .map(([key, text]) => `<button data-level="${key}">${esc(text)}</button>`)
    .join('<span aria-hidden="true">›</span>');
  path.onclick = (event) => {
    const level = event.target.closest("button")?.dataset.level;
    if (!level) return;
    if (level === "entry" || level === "log") {
      revealDetail();
      $("detail").scrollTop = 0;
      if (level === "entry") $("entry").scrollIntoView({ block: "nearest" });
      return;
    }
    op = level === "all" ? "" : l.op;
    $("query").value = "";
    $("kind").value = "";
    familyScope = level === "family" ? l.family : "";
    render();
    $("rows")
      .querySelector('.row[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest" });
  };
  path.scrollLeft = path.scrollWidth;
}
function visitLogEntry(log, record, proof) {
  op = familyScope = $("query").value = $("kind").value = "";
  if ($("state").value && $("state").value !== log.state)
    $("state").value = log.state;
  chosen = log.raw.name;
  analyzing = false;
  render();
  if (record) {
    $("entryFilter").value = "";
    $("entryFilter").oninput();
    if (proof) $("numbers").inspect(record, proof);
    else $("numbers").go(record.Index);
  }
  revealDetail();
}

// Only retain verified public entries for the current page session.
const verifiedSightings = new Map();
let locateReturn;
function returnToLookup(log, record) {
  return !!locateReturn && locateReturn.id === log?.raw.log_id && locateReturn.index === record.Index &&
    locateReturn.leaf === record.LeafHash;
}

let sightingRefresh;
function scheduleSightingRefresh() {
  clearTimeout(sightingRefresh);
  sightingRefresh = setTimeout(() => $("entry")?.querySelector(".showSightings")?.refresh?.(), 180);
}

function rememberSightings(results) {
  for (const { LogID, Entry, Proof } of results) {
    if (!Entry || !Proof) continue;
    const key = LogID + ":" + Entry.Index;
    verifiedSightings.delete(key);
    verifiedSightings.set(key, { log: LogID, record: Entry, proof: Proof });
    if (verifiedSightings.size > 64)
      verifiedSightings.delete(verifiedSightings.keys().next().value);
  }
}

function matchingSightings(current, log, proof, rows, confirmed = []) {
  const known = new Map(logs.map(l => [l.raw.log_id, l]));
  const matches = new Map();
  function add(id, record, evidence, fromLookup = false) {
    const target = known.get(id);
    if (!target) return;
    const exact = current.Fingerprint && current.Fingerprint === record.Fingerprint;
    const related = current.IssuanceHash && current.IssuanceHash === record.IssuanceHash;
    if (!exact && !related && !fromLookup) return;
    const selected = id === log?.raw.log_id && current.Index === record.Index;
    if (selected && current.LeafHash !== record.LeafHash) return;
    matches.set(id + ":" + record.Index, { target, record, proof: evidence, selected, exact, fromLookup });
  }
  for (const row of rows) add(row.log, row);
  if (log) add(log.raw.log_id, current, proof);
  for (const item of verifiedSightings.values()) add(item.log, item.record, item.proof);
  for (const s of confirmed) add(s.LogID, s.Entry, s.Proof, true);
  return Array.from(matches.values()).sort((a, b) =>
    Date.parse(a.record.Timestamp) - Date.parse(b.record.Timestamp));
}

function sightingTime(timestamp, previous) {
  const at = Date.parse(timestamp);
  if (!Number.isFinite(at)) return "<time>Time unavailable</time>";
  const date = new Date(at);
  const day = date.toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
  const elapsed = at - Date.parse(previous);
  let gap = "";
  if (elapsed === 0) gap = "Same time";
  else if (elapsed > 0) {
    const [unit, divisor] = elapsed < 1000 ? ["ms", 1]
      : elapsed < 60000 ? ["s", 1000]
      : elapsed < 3600000 ? ["min", 60000]
      : elapsed < 86400000 ? ["h", 3600000] : ["d", 86400000];
    gap = "+" + (elapsed / divisor).toLocaleString("en-US", { maximumFractionDigits: 3 }) + " " + unit;
  }
  const iso = date.toISOString();
  return `<time datetime="${iso}">${day}<strong>${iso.slice(11, 23)}</strong>UTC</time>
    ${gap ? `<span class="sightingGap">${gap}</span>` : ""}`;
}

async function sightingSummary(log, record, proof, confirmed) {
  let rows = [], unavailable = false;
  try {
    rows = await ctIndex.sightings(record);
  } catch {
    unavailable = true;
  }
  const items = matchingSightings(record, log, proof, rows, confirmed);
  const count = new Set(items.map(item => item.target.raw.log_id)).size;
  const logsLabel = count + (count === 1 ? " log" : " logs");
  const verified = items.filter(item => item.proof).length;
  const preview = unavailable ? "Index unavailable"
    : items.length === 1 ? "1 known log" : items.length + " entries in " + logsLabel;
  return { items, logsLabel, unavailable, preview, verified };
}

function mountSightingPreview(button, log, record, proof) {
  let request = 0;
  button.refresh = async () => {
    const token = ++request;
    const { preview, verified } = await sightingSummary(log, record, proof);
    if (!button.isConnected || token !== request) return;
    const back = returnToLookup(log, record);
    button.querySelector("strong").textContent = back ? "Back to Locate results" : "Certificate sightings";
    button.setAttribute("aria-controls", back ? "locate" : "certificateSightings");
    button.querySelector(".sightingPreview").textContent = preview +
      (verified ? " · " + verified + " verified" : "");
    button.removeAttribute("aria-busy");
  };
  button.refresh();
}

async function openSightings(log, record, proof) {
  const dialog = $("certificateSightings");
  const list = $("sightingList");
  const status = $("sightingStatus");
  $("sightingName").textContent = record.Names?.[0] || record.Subject || "Certificate";
  const controller = new AbortController();
  dialog.onclose = () => {
    controller.abort();
    list.onclick = null;
  };
  const loading = document.createElement("li");
  loading.textContent = "Checking indexed entries…";
  list.replaceChildren(loading);
  status.textContent = "";
  $("proofCount").textContent = "";
  dialog.showModal();
  const summary = await sightingSummary(log, record, proof);
  if (!loading.isConnected || !dialog.open) return;
  renderTimeline(list, status, $("proofCount"), summary, controller, item => {
    dialog.close();
    visitLogEntry(item.target, item.record, item.proof);
  });
}

function renderTimeline(list, status, proofCount, summary, controller, visitEntry, activity) {
  const { items, logsLabel, unavailable } = summary;
  status.textContent = unavailable ? "Index unavailable · Showing known entries"
    : items.length === 1 ? "1 entry in 1 log"
    : items.length + " entries across " + logsLabel;
  list.scrollTop = 0;
  function updateProofCount() {
    const verified = items.filter(item => item.proof).length;
    proofCount.textContent = items.length === 1
      ? verified ? "Inclusion verified" : "Inclusion unchecked"
      : verified + " of " + items.length + " inclusions verified";
  }
  updateProofCount();
  list.innerHTML = items.map(({ target, record: r, proof, selected, exact, fromLookup }, i) => {
    const label = exact ? "Same fingerprint" : "Matching signed fields";
    const canVerify = !proof && r.LeafHash && bundled.get(target.raw.name) === target.raw.log_id;
    const kind = r.Kind === "Precertificate" ? "Precertificate" : "Certificate";
    return `<li data-verified="${!!proof}" ${selected ? 'aria-current="true"' : ""}>
      <div class="sightingWhen">${sightingTime(r.Timestamp, items[i - 1]?.record.Timestamp)}</div>
      <div class="sightingRail" aria-hidden="true"><span></span></div>
      <div class="sightingBody">
        <div class="sightingTitle"><strong>${esc(target.raw.description)}</strong>
          ${selected ? '<span>Selected</span>' : fromLookup ? '<span>Located</span>' : ""}</div>
        <div>${kind} logged · #${r.Index.toLocaleString("en-US")}</div>
        ${selected || fromLookup ? "" : `<div>${label}</div>`}
        <div class="sightingActions">
          <span class="proofState">${proof ? "Inclusion verified" : "Observed"}</span>
          ${canVerify ? `<button data-verify="${i}">Verify inclusion</button>` : ""}
          <button data-visit="${i}" ${selected && !proof ? "hidden" : ""}>${proof ? "View proof" : "Open entry"} ›</button>
        </div>
        <details class="sightingChecks" ${proof ? "" : "hidden"}>
          <summary>What was checked</summary>
          <div>${proof ? proofChecks(proof) : ""}</div>
        </details>
        <div role="status" class="sightingError"></div>
      </div>
    </li>`;
  }).join("");
  list.onclick = async event => {
    const check = event.target.closest("[data-verify]");
    if (check) {
      const item = items[check.dataset.verify];
      const { target, record } = item;
      const query = { Hash: record.LeafHash, LogID: target.raw.log_id };
      if (target.kind === "Static CT") query.Index = record.Index;
      const line = check.closest("li");
      const errorText = line.querySelector(".sightingError");
      errorText.textContent = proofRequestText(false);
      line.setAttribute("aria-busy", "true");
      check.disabled = true;
      check.textContent = "Checking proof…";
      try {
        const result = await requestLocation(query, controller.signal, activity);
        if (!list.isConnected || controller.signal.aborted) return;
        const match = result.Results?.find(s => s.Proof && s.LogID === query.LogID &&
          s.Entry?.Index === record.Index && s.Entry.LeafHash === record.LeafHash);
        if (!match) throw Error(result.Results?.find(s => s.LogID === query.LogID)?.Error ||
          "The response did not confirm this entry’s index and leaf hash.");
        rememberSightings([match]);
        item.record = match.Entry;
        item.proof = match.Proof;
        errorText.textContent = "";
        const checks = line.querySelector(".sightingChecks");
        checks.querySelector("div").innerHTML = proofChecks(match.Proof);
        checks.hidden = false;
        checks.open = true;
        line.dataset.verified = "true";
        line.querySelector(".proofState").textContent = "Inclusion verified";
        updateProofCount();
        const visit = line.querySelector("[data-visit]");
        visit.hidden = false;
        visit.textContent = "View proof ›";
        // Preserve keyboard navigation without stealing focus after a pointer click.
        if (event.detail === 0 && (document.activeElement === check ||
            document.activeElement === document.body || document.activeElement === check.closest("dialog"))) {
          visit.focus({ preventScroll: true });
        }
        check.remove();
      } catch (error) {
        if (controller.signal.aborted) return;
        check.disabled = false;
        check.textContent = "Retry verification";
        errorText.textContent = proofProblem(error.message);
      } finally {
        line.removeAttribute("aria-busy");
      }
      return;
    }
    const button = event.target.closest("[data-visit]");
    if (!button) return;
    visitEntry(items[button.dataset.visit]);
  };
}
function showRecord(entry, e, imported, field, getTree, proof, log) {
  const isPre = e.Kind === "Precertificate";
  const name = e.Names?.[0] || e.Subject || "Unnamed certificate";
  const group = (title, content) =>
    `<details><summary>${esc(title)}</summary>${content}</details>`;
  const names = e.Names || [];
  const issuer = e.Issuer || "Unavailable";
  const shortIssuer = issuer.match(/^CN=([^,\\]+)(?:,|$)/)?.[1] || issuer;
  const validity =
    e.From && e.Until ? date(e.From) + " – " + date(e.Until) : "Unknown";
  const summary = e.Serial
    ? field("Issuer", shortIssuer) + field("Valid dates", validity)
    : field("Certificate", "Could not decode. See Raw for the original bytes.");
  const hash = (label, value) =>
    group(label, "<pre>" + esc(value || "Unavailable") + "</pre>");
  const guidance = {
    Overview: [
      isPre ? "Precertificate" : "Certificate",
      isPre
        ? "A CA submits a precertificate to collect signed timestamps before signing the final certificate. The final certificate may never appear in this log."
        : "The log recorded a signed certificate. A CA or another party can submit it after issuance.",
      "Entry numbers start at zero. The log timestamp can differ from the start of the certificate’s validity.",
    ],
    Details: [
      "Certificate fields",
      "DNS names list the hosts covered by the certificate. The issuer assigns the serial number.",
      "The subject key belongs to the certificate holder. The signature algorithm describes how the issuer signed the certificate.",
    ],
    Tree: [
      "Reading the Merkle tree",
      "Squares represent entries. Circles combine the two hashes below them in left-to-right order. Triangles mark branches that continue below the diagram.",
      "Blue follows the selected leaf. Blue outlines mark sibling hashes used in a proof, ordered from leaf to root. Select a node to inspect it.",
      "The diagram shows tree structure. A verified proof links the leaf to a tree head signed by the log using its listed key.",
    ],
    Raw: [
      "Leaf hash and fingerprint",
      "The leaf hash covers the encoded log entry with its CT leaf prefix. The DER fingerprint covers only the certificate bytes.",
      "Use the leaf hash for inclusion lookups and the fingerprint to compare certificates.",
    ],
  };
  const sightingsButton = !imported && e.Fingerprint ? `
    <button class="showSightings" aria-haspopup="dialog" aria-controls="${returnToLookup(log, e) ? "locate" : "certificateSightings"}" aria-busy="true">
      <svg class="sightingSymbol" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true">
        <path d="M7 6.5v11M9 6l6 4M9 18l6-4"/>
        <circle cx="7" cy="5" r="2.5"/><circle cx="7" cy="19" r="2.5"/><circle cx="17" cy="12" r="3"/>
      </svg>
      <span><strong>${returnToLookup(log, e) ? "Back to Locate results" : "Certificate sightings"}</strong><span class="sightingPreview">Checking local index…</span></span>
      <svg class="glyph" width="14" height="14" aria-hidden="true"><use href="#glyph-next"/></svg>
    </button>` : "";
  const sections = {
    Overview: `<dl class="properties">${summary}${field("Logged", date(e.Timestamp))}</dl>`,
    Details: [
      group(
        "DNS names (" + names.length + ")",
        "<pre>" + esc(names.join("\n") || "None listed") + "</pre>",
      ),
      group(
        "Subject and issuer",
        "<dl>" +
          field("Subject", e.Subject || "Empty subject") +
          field("Issuer", issuer) +
          "</dl>",
      ),
      group(
        "Exact times (UTC)",
        "<dl>" +
          field("Logged at", e.Timestamp) +
          field("Valid from", e.From || "Unavailable") +
          field("Valid until", e.Until || "Unavailable") +
          "</dl>",
      ),
      group(
        "Serial number, key and signature",
        "<dl>" +
          field("Serial number", e.Serial || "Unavailable") +
          field("Subject public key", e.PublicKeyAlgorithm || "Unavailable") +
          (e.Curve ? field("Subject key curve", e.Curve) : "") +
          field("Signature algorithm", e.Algorithm || "Unavailable") +
          (e.Algorithm?.startsWith("ECDSA-")
            ? field(
                "Signing key curve",
                e.SigningCurve ||
                  "Unknown · no verified signing key in this entry",
              )
            : "") +
          "</dl>",
      ),
    ].join(""),
    Tree: "",
    Raw: [
      hash("Leaf hash · SHA-256", e.LeafHash),
      hash("DER fingerprint · SHA-256", e.Fingerprint),
      hash("Leaf · Base64", e.Leaf),
      hash("Certificate DER · Base64", e.DER),
    ].join(""),
  };

  function draw(tab) {
    entry.followTree = tab === "Tree";
    const view = tab === "Tree" ? getTree() : null;
    if (view) sections.Tree = view.html;
    const [heading, ...paragraphs] = guidance[tab];
    entry.innerHTML = `<div class="entryHeading"><strong class="entryName">${esc(name)}</strong>
      <button class="entryHelp" popovertarget="entryGuide" aria-label="Help for ${tab}" title="${heading}"><svg class="glyph" width="17" height="17" aria-hidden="true"><use href="#glyph-helpButton"/></svg></button>
    </div>
    <div id="entryGuide" popover aria-label="${heading}"><div><strong>${heading}</strong>${paragraphs.map((text) => "<p>" + text + "</p>").join("")}
      <p>Inclusion checks do not establish certificate trust or authenticate supplementary data.</p></div>
    </div><p class="entryMeta">${esc(e.Kind)} #${e.Index} · ${names.length} DNS ${names.length === 1 ? "name" : "names"}</p>${sightingsButton}<div class="switch" aria-label="Entry view">${Object.keys(
      sections,
    )
      .map(
        (k) =>
          `<button data-tab="${k}" aria-pressed="${k === tab}">${k}</button>`,
      )
      .join("")}</div>
 <div class="record${tab === "Raw" ? " raw" : ""}">${sections[tab]}</div>
 <details class="provenance"><summary>${proof ? (view ? "Verification details" : "Inclusion verified") : (imported ? "Local file" : "Log entry") + " · Inclusion unchecked"}</summary>
 <dl class="properties">${field("Source", imported ? "Imported file" : "CT log")}${field("Leaf inclusion", proof ? "Verified" : "Unchecked")}${field("Head signature", proof ? "Verified" : "Unchecked")}${field("Certificate trust", "Unchecked")}${field("Supplementary data", "Unchecked")}</dl></details>`;
    const sightings = entry.querySelector(".showSightings");
    if (sightings) mountSightingPreview(sightings, log, e, proof);
    const guide = entry.querySelector("#entryGuide");
    if (guide) {
      const trigger = entry.querySelector(".entryHelp");
      const dismiss = () => {
        if (guide.isConnected) guide.hidePopover();
      };
      guide.onbeforetoggle = (event) => {
        if (event.newState === "closed") {
          $("detail").removeEventListener("scroll", dismiss);
          return;
        }
        $("detail").addEventListener("scroll", dismiss, { once: true });
        const box = trigger.getBoundingClientRect();
        const above = box.bottom > innerHeight / 2;
        const right = Math.max(
          8,
          Math.min(innerWidth - box.right - 8, Math.max(8, innerWidth - 328)),
        );
        guide.style.setProperty("--guide-right", right + "px");
        guide.style.setProperty(
          "--guide-tip",
          innerWidth - right - box.left - box.width / 2 + "px",
        );
        guide.style.setProperty(
          "--guide-offset",
          (above ? innerHeight - box.top : box.bottom) + 8 + "px",
        );
        guide.dataset.side = above ? "above" : "below";
      };
    }
    if (view) {
      view.mount(entry.querySelector(".merkle"));
      const fetchHead = entry.querySelector(".treeFetch");
      if (fetchHead)
        fetchHead.onclick = async () => {
          fetchHead.disabled = true;
          const status = fetchHead.nextElementSibling;
          status.textContent = "Fetching head…";
          await $("head").onclick();
          if (fetchHead.isConnected) {
            status.textContent = "Tree head unavailable. Try again later.";
            fetchHead.disabled = false;
          }
        };
    }
    entry.scrollTop = 0;
  }
  entry.onclick = (event) => {
    const button = event.target.closest("button");
    if (button?.classList?.contains("showSightings")) {
      if (returnToLookup(log, e)) return $("openLocate").click();
      return openSightings(log, e, proof);
    }
    const key = button?.dataset.tab;
    if (key && Object.hasOwn(sections, key)) {
      draw(key);
      entry.querySelector('[aria-pressed="true"]')?.focus();
    }
  };
  draw(entry.followTree ? "Tree" : "Overview");
  return () => {
    if (entry.followTree && entry.querySelector(".merkle")) draw("Tree");
  };
}

// Recognize prefixes only for fields in this scope, so URLs and colon-separated
// fingerprints also work as plain search terms.
function searchText(value) {
  return String(value).replace(/[‘’]/g, "'").toLowerCase();
}
function searchTerms(input) {
  input = input
    .replace(/[“”]/g, '"')
    .trim()
    .replace(/^serial(?:\s+number)?\s*[:=]\s*/i, "serial:");
  // Keep pasted byte pairs together without consuming the next filter.
  input = input.replace(
    /(^|\s)(serial:)?((?:[a-f0-9]{2}\s+)+[a-f0-9]{2})(?=\s|$)/gi,
    (_, space, prefix, bytes) =>
      space + (prefix || "") + bytes.replace(/\s+/g, ":"),
  );
  return (input.trim().match(/(?:[^"\s]+|"[^"]*"?)+/g) || [])
    .map((token) => searchText(token.replaceAll('"', "")))
    .filter(Boolean);
}

// The decoder stores serials as lower-case hexadecimal integers.
function serialHex(term) {
  if (/^dec:\d{1,160}$/.test(term)) return BigInt(term.slice(4)).toString(16);
  const hex = term.replace(/^0x/, "").replace(/[:\s-]/g, "");
  return /^[a-f0-9]+$/.test(hex) ? hex.replace(/^0+(?=.)/, "") : null;
}
function serialLookup(terms) {
  const explicit = terms.find((t) => t.startsWith("serial:"));
  const raw = explicit?.slice(7) ?? (terms.length === 1 ? terms[0] : "");
  if (
    !explicit &&
    !/^(?:0x[0-9a-f]+|[0-9a-f]{2}(?:[:-][0-9a-f]{2})+|[0-9a-f]{16,40})$/.test(
      raw,
    )
  )
    return null;
  let hex = serialHex(raw);
  if (!hex || hex.length > 40) return null;
  if (hex.length % 2) hex = "0" + hex;
  // crt.sh looks up the signed ASN.1 INTEGER encoding.
  return /^[89a-f]/.test(hex) ? "00" + hex : hex;
}

function matchesField(key, value, term) {
  if (value == null) return false;
  const text = searchText(value);
  if (key === "index")
    return text === term.replace(/^#/, "").replaceAll(",", "");
  if (key === "type" || key === "state") return text === term;
  if (key === "serial") return text === serialHex(term);
  if (["fingerprint", "leaf"].includes(key)) {
    const hex = term.replace(/^0x/, "").replace(/[: -]/g, "");
    if (!/^[a-f0-9]+$/.test(hex)) return false;
    return text.includes(hex);
  }
  return text.includes(term);
}

function searchFields(terms, fields, report) {
  return terms.every((token) => {
    const colon = token.indexOf(":");
    const prefix = token.slice(0, colon);
    const key =
      colon > 0 && Object.hasOwn(fields, prefix)
        ? prefix
        : /^#[\d,]+$/.test(token)
          ? "index"
          : "";
    const term = key && colon > 0 ? token.slice(colon + 1) : token;
    if (!term) return false;
    for (const k of key ? [key] : Object.keys(fields)) {
      if (!key && ["leaf", "fingerprint"].includes(k) && term.length < 8)
        continue;
      const hex = ["leaf", "fingerprint", "serial"].includes(k);
      for (const v of fields[k] || []) {
        if (v == null) continue;
        const text = String(v);
        if (
          key || hex
            ? !matchesField(k, v, term)
            : !searchText(text).includes(term)
        )
          continue;
        if (report) {
          const needle = hex
            ? k === "serial"
              ? text
              : term.replace(/^0x/, "").replace(/[: -]/g, "")
            : key === "index"
              ? text
              : term;
          report(k, text, needle);
        }
        return true;
      }
    }
    return false;
  });
}
function logFields(l) {
  return {
    operator: [l.op],
    name: [l.raw.description, l.raw.name, l.shard],
    family: [l.family],
    id: [l.raw.log_id],
    url: [l.raw.url, l.raw.monitoring_url, l.raw.submission_url],
    state: [l.state, labels[l.state]],
    api: [l.kind, l.kind.replaceAll(" ", "")],
  };
}
function matchesLog(l, terms, report) {
  return searchFields(terms, logFields(l), report);
}
function matchesEntry(r, terms, report, log) {
  return searchFields(
    terms,
    {
      serial: [r.Serial],
      dns: r.Names || [],
      issuer: [r.Issuer],
      subject: [r.Subject],
      type: [r.Kind, r.Kind === "Precertificate" ? "precert" : "cert"],
      fingerprint: [r.Fingerprint],
      leaf: [r.LeafHash],
      logged: [r.Timestamp],
      expires: [r.Until],
      algorithm: [r.Algorithm],
      curve: [r.Curve],
      signingcurve: [r.SigningCurve],
      index: [r.Index],
      ...log,
    },
    report,
  );
}
