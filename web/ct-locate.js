"use strict";
(() => {
  const dialog = $("locate"),
    run = $("runLocate"),
    status = $("locateStatus"),
    results = $("sightings"),
    log = $("locateLog"),
    id = $("locateID");
  const directory = flatten(ctSnapshot).sort((a, b) =>
    a.raw.description.localeCompare(b.raw.description),
  );
  log.add(new Option("Enter a log ID…", ""));
  for (const l of directory)
    log.add(new Option(l.raw.description, l.raw.log_id));
  let mode = "website",
    activity,
    request,
    timeline,
    sightings = [];
  function privacy() {
    const notice = $("locatePrivacy");
    notice.hidden = mode === "website" && !hosted;
    notice.textContent = mode === "website"
      ? hosted
        ? "Cloudflare screens the hostname for malware, phishing and adult content. Chains may be cached for five minutes."
        : ""
      : hosted ? "Locate sends your input to ct-explorer.app for verification. Use public certificates only."
      : "Only listed CT logs receive proof and entry requests.";
  }
  privacy();
  lookupSteps(mode, "source");
  function showResults(open) {
    $("locateInputs").hidden = open;
    $("lookupResults").hidden = !open;
    $("lookupBack").hidden = !open;
    $("locateTitle").textContent = open
      ? "Certificate sightings"
      : "Locate certificate";
    $("locateForm").scrollTop = 0;
    $("lookupResults").scrollTop = 0;
    if (open && !activity?.reviewing) $("lookupSubject").focus();
  }
  $("lookupBack").onclick = () => {
    if (activity?.reviewing) {
      $("toggleRequests").click();
      return;
    }
    reset();
    const input = mode === "website" ? $("websiteName")
      : mode === "hash" ? $("locateHash")
      : pem.hidden ? $("pickCert") : pem;
    input.focus({ preventScroll: true });
  };
  const review = lookupReview();
  function reset() {
    review.reset();
    $("lookupClearance").hidden = true;
    toggleCertificate(false, false);
    setCertificates([], "");
    $("certificateFields").innerHTML = "";
    if (!$("lookupResults").hidden) showResults(false);
    activity?.dispose();
    lookupSteps(mode, "source");
    $("lookupOrganization").hidden = true;
    $("lookupSummary").className = "";
    activity = null;
    request?.abort();
    request = null;
    run.disabled = false;
    run.textContent = "Locate";
    status.textContent = "";
    results.innerHTML = "";
    $("websiteChain").innerHTML = "";
    $("websiteChain").onclick = null;
    sightings = [];
    timeline?.abort();
    timeline = null;
    locateReturn = null;
    $("lookupTimeline").hidden = true;
    $("lookupEntries").replaceChildren?.();
    $("lookupEntries").onclick = null;
    $("entry")?.querySelector(".showSightings")?.refresh?.();
  }
  function matchLog() {
    const raw = id.value.trim().replaceAll(":", "");
    const l = directory.find(
      (l) =>
        l.raw.log_id === raw ||
        (/^[a-f\d]{64}$/i.test(raw) &&
          [...atob(l.raw.log_id)]
            .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
            .join("") === raw.toLowerCase()),
    );
    log.value = l?.raw.log_id || "";
    $("locateIndexLabel").hidden = l?.kind !== "Static CT";
  }
  id.oninput = matchLog;
  log.onchange = () => {
    id.value = log.value;
    $("locateIDLabel").hidden = !!log.value;
    matchLog();
    if (!log.value) id.focus();
  };
  $("openLocate").onclick = () => {
    if (!id.value) {
      id.value = selectedLog?.raw.log_id || "";
      matchLog();
      $("locateIDLabel").hidden = !!log.value;
    }
    if ($("lookupResults").hidden) reset();
    dialog.showModal();
    if (mode === "website" && $("lookupResults").hidden) $("websiteName").focus();
    if (locateReturn) {
      const back = $("lookupEntries").querySelector('[data-visit="' + locateReturn.position + '"]');
      back?.focus({ preventScroll: true });
      back?.scrollIntoView({ block: "nearest" });
    }
  };
  $("closeLocate").onclick = () => dialog.close();
  dialog.oncancel = (event) => {
    if (!drawer.hidden) {
      event.preventDefault();
      toggleCertificate(false);
      return;
    }
    if (activity?.reviewing) {
      event.preventDefault();
      $("toggleRequests").click();
      return;
    }
    if (guide.hidden) return;
    event.preventDefault();
    toggleGuide(false);
    help.focus();
  };
  dialog.onclose = () => {
    toggleCertificate(false, false);
    if (!guide.hidden) toggleGuide(false);
    if (request) reset();
  };
  $("locateModes").onclick = (event) => {
    const button = event.target.closest("[data-mode]");
    if (!button || mode === button.dataset.mode) return;
    mode = button.dataset.mode;
    privacy();
    reset();
    for (const b of $("locateModes").children) {
      b.setAttribute("aria-pressed", String(b === button));
      $(b.dataset.mode + "Lookup").hidden = b !== button;
    }
    if (mode === "website") $("websiteName").focus();
  };
  const fileInput = $("certificateFile"),
    pem = $("certificateText"),
    issuer = $("issuerFile");
  const browser = $("exportBrowser"),
    guide = $("exportGuide"),
    help = $("exportHelp");
  const fileStep = [
    "file",
    "Choose your downloaded file",
    "Select the PEM file you just saved. If it contains only the site certificate, use Add issuer for the issuing certificate.",
  ];
  function chromiumSteps(edge) {
    return [
      [
        "site",
        "Open the site controls",
        "Visit the HTTPS site in another tab. Click the " +
          (edge ? "padlock" : "sliders") +
          " to the left of the address.",
      ],
      [
        "secure",
        "Choose Connection is secure",
        "This opens the security details for the site.",
      ],
      [
        "valid",
        edge ? "Click the certificate icon" : "Choose Certificate is valid",
        "Open the certificate viewer to see who issued the site’s certificate.",
      ],
      [
        "details",
        "Open Details",
        "Look for the Details tab next to General in the certificate viewer.",
      ],
      [
        "export",
        "Export the site certificate",
        "Select the website at the bottom of the certificate hierarchy, then click Export.",
      ],
      [
        "chain",
        "Save the full chain",
        "Choose “Base-64 encoded ASCII, certificate chain” as the format. Save the PEM file in Downloads.",
      ],
      fileStep,
    ];
  }
  const exportSteps = {
    chrome: chromiumSteps(false),
    edge: chromiumSteps(true),
    firefox: [
      [
        "site",
        "Open site information",
        "Visit the HTTPS site in another tab. Click the shield or padlock beside its address.",
      ],
      [
        "secure",
        "Choose Connection secure",
        "Click the arrow beside the connection status.",
      ],
      [
        "more",
        "Choose More site information",
        "On older versions, look for More information at the bottom of the panel.",
      ],
      [
        "pageInfo",
        "Click View Certificate",
        "In the Page Info window, open Security to find this button.",
      ],
      [
        "pem",
        "Download PEM (chain)",
        "On the website’s certificate tab, scroll to Miscellaneous. Choose PEM (chain) to include the issuer.",
      ],
      fileStep,
    ],
    safari: [
      [
        "safari",
        "Open Connection Security Details",
        "Visit the HTTPS site in another tab and open the Safari menu. In older versions, click the padlock beside the address.",
      ],
      [
        "show",
        "Click Show Certificate",
        "This opens the certificate hierarchy for the site.",
      ],
      [
        "siteFile",
        "Save the website certificate",
        "Select the website in the list. Drag its large certificate icon to your desktop and name the file site.cer.",
      ],
      [
        "issuerFile",
        "Save the issuer too",
        "Select the certificate directly above the website. Drag its icon to your desktop and name it issuer.cer.",
      ],
      [
        "file",
        "Choose site.cer first",
        "Select site.cer from your desktop. Then click Add issuer and choose issuer.cer.",
      ],
    ],
    mobile: [
      [
        "export",
        "Export on a computer",
        "If your phone can’t export certificates, open the site on a computer. Select its browser above for instructions.",
      ],
      [
        "file",
        "Transfer the certificate",
        "Save the exported PEM file to your phone’s Files or Downloads folder, then choose it here.",
      ],
    ],
    other: [
      [
        "site",
        "Open site information",
        "Visit the HTTPS site in another tab. Look for a padlock or site controls to the left of the address.",
      ],
      [
        "export",
        "Export the full chain",
        "Open the certificate viewer and select the website. Export the full chain as PEM, with the site certificate first.",
      ],
      fileStep,
    ],
  };
  function detectBrowser(nav) {
    const ua = nav?.userAgent || "";
    if (
      /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
      (/Macintosh/.test(ua) && nav.maxTouchPoints > 1)
    )
      return "mobile";
    if (/Edg(e)?\//.test(ua)) return "edge";
    if (/Firefox\//.test(ua)) return "firefox";
    if (/Chrome\/|Chromium\//.test(ua)) return "chrome";
    if (/Safari\//.test(ua) && /Macintosh/.test(ua)) return "safari";
    return "other";
  }
  let step = 0;
  browser.value = detectBrowser(globalThis.navigator);
  function drawStep() {
    const steps = exportSteps[browser.value];
    const label = {
      chrome: "Chrome",
      edge: "Edge",
      firefox: "Firefox",
      safari: "Safari",
    }[browser.value];
    $("exportLabel").textContent = label
      ? "How to export from " + label
      : "How to export a certificate";
    $("exportIntro").textContent =
      "Illustrated guide · " + steps.length + " steps";
    $("exportProgress").textContent =
      "Step " + (step + 1) + " of " + steps.length;
    const [scene, heading, copy] = steps[step];
    $("exportHeading").textContent = heading;
    $("exportCopy").textContent = copy;
    const image = $("exportImage"),
      last = step === steps.length - 1;
    image.innerHTML = exportIllustration(
      scene,
      browser.value,
      document.documentElement?.dataset?.appearance === "dark",
    );
    image.title = last ? "Choose file…" : "Click the illustration to continue";
    image.setAttribute("aria-label", heading + ". " + image.title);
    $("exportSteps").innerHTML = steps
      .map(
        ([, name], i) =>
          `<button data-step="${i}" aria-label="Step ${i + 1}. ${name}" title="${name}" ${step === i ? 'aria-current="step"' : ""}></button>`,
      )
      .join("");
    $("exportBack").textContent = step ? "Back" : "Locate";
    $("exportNext").textContent = last ? "Choose file…" : "Next";
  }
  function toggleGuide(open) {
    guide.hidden = !open;
    $("locateForm").hidden = open;
    $("locateTitle").textContent = open
      ? "Export certificate"
      : "Locate certificate";
    help.setAttribute("aria-expanded", String(open));
    $("locateForm").scrollTop = 0;
    if (open) {
      drawStep();
      browser.focus();
    }
  }
  drawStep();
  help.onclick = () => {
    step = 0;
    toggleGuide(true);
  };
  browser.onchange = () => {
    step = 0;
    drawStep();
  };
  $("exportSteps").onclick = (event) => {
    const target = event.target.closest("[data-step]");
    if (!target) return;
    step = Number(target.dataset.step);
    drawStep();
    $("exportSteps").children[step]?.focus();
  };
  $("exportBack").onclick = () => {
    if (!step) {
      toggleGuide(false);
      help.focus();
      return;
    }
    step--;
    drawStep();
  };
  $("exportImage").onclick = () => $("exportNext").click();
  $("exportNext").onclick = () => {
    if (step === exportSteps[browser.value].length - 1) {
      toggleGuide(false);
      help.focus();
      fileInput.click();
      return;
    }
    step++;
    drawStep();
  };

  function showPaste(open) {
    pem.hidden = !open;
    $("pickCert").hidden = open;
    $("togglePaste").textContent = open ? "Choose file…" : "Paste PEM";
    $("togglePaste").setAttribute("aria-expanded", String(open));
    if (open) pem.focus();
  }
  function updateFiles() {
    const file = fileInput.files[0],
      ca = issuer.files[0];
    $("certName").textContent =
      file?.name || "Choose a certificate or drop it here";
    $("certFormat").textContent = file
      ? "Click to replace"
      : "PEM chain or DER certificate";
    $("clearCert").hidden = !(file || pem.value || ca);
    $("attachedIssuer").hidden = !ca;
    $("issuerName").textContent = ca ? "Issuer · " + ca.name : "";
    $("pickIssuer").textContent = ca ? "Replace issuer…" : "Add issuer…";
  }
  $("pickCert").onclick = () => fileInput.click();
  $("pickIssuer").onclick = () => issuer.click();
  $("togglePaste").onclick = () => {
    if (!pem.hidden && pem.value) fileInput.click();
    else {
      showPaste(pem.hidden);
      reset();
    }
  };
  $("removeIssuer").onclick = () => {
    issuer.value = "";
    updateFiles();
    reset();
  };
  $("clearCert").onclick = () => {
    issuer.value = fileInput.value = pem.value = "";
    showPaste(false);
    updateFiles();
    reset();
    $("pickCert").focus();
  };
  $("locateInputs").oninput = (event) => {
    if (event.target !== issuer && event.target !== $("evidenceFile")) reset();
  };
  fileInput.onchange = () => {
    if (!fileInput.files.length) return;
    pem.value = "";
    showPaste(false);
    toggleGuide(false);
    updateFiles();
    reset();
    $("pickCert").focus();
  };
  issuer.onchange = () => {
    const fromResults = !$("lookupResults").hidden;
    updateFiles();
    reset();
    if (fromResults) run.focus();
  };
  pem.oninput = () => {
    if (pem.value) fileInput.value = "";
    updateFiles();
  };
  const area = $("certArea");
  area.ondragover = (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    area.classList.add("dragging");
  };
  area.ondragleave = () => area.classList.remove("dragging");
  area.ondrop = (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    area.classList.remove("dragging");
    const files = event.dataTransfer.files;
    if (files.length !== 1) {
      status.textContent = "Drop a single certificate or PEM chain file.";
      return;
    }
    fileInput.files = files;
    fileInput.onchange();
  };
  async function encode(file, text = "") {
    if (file?.size > 700000 || text.length > 700000)
      throw Error("Use a certificate file under 700 KB.");
    const bytes = file
      ? new Uint8Array(await file.arrayBuffer())
      : new TextEncoder().encode(text);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    if (binary.includes("PRIVATE KEY-----"))
      throw Error("Remove all private keys before lookup.");
    return btoa(binary);
  }
  let widgetScript;
  async function websiteToken(signal, trace, challenge) {
    const { sitekey } = await lookupJSON("Browser check settings", "/ct-api/website-config", { signal }, trace);
    signal.throwIfAborted();
    const url = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    if (!widgetScript)
      await trace.measure("Load Turnstile", "GET " + url, () => loadWidget(url));
    else await widgetScript;
    signal.throwIfAborted();
    return trace.measure("Browser check", "Turnstile widget · Includes interaction time", () => verifyWidget(sitekey, signal, challenge));
  }
  function loadWidget(url) {
    widgetScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url;
      script.onload = resolve;
      script.onerror = () => {
        widgetScript = null;
        reject(Error("Could not load the browser check. Try Certificate instead."));
      };
      document.head.append(script);
    });
    return widgetScript;
  }
  async function verifyWidget(sitekey, signal, challenge) {
    let widget;
    try {
      return await new Promise((resolve, reject) => {
        const fail = () => reject(Error("Browser check expired or failed. Try again."));
        signal.addEventListener("abort", fail, { once: true });
        widget = turnstile.render(challenge, {
          sitekey, action: "website", size: "flexible", callback: resolve,
          "error-callback": fail, "expired-callback": fail, "timeout-callback": fail,
        });
      });
    } finally {
      if (widget !== undefined) turnstile.remove(widget);
    }
  }
  async function websiteChain(signal, trace, input = $("websiteName"), progress = status, challenge = $("websiteChallenge")) {
    const host = input.value.trim().toLowerCase();
    if (!/^[a-z0-9-]+(?:[.][a-z0-9-]+)+$/.test(host) || /[.]\d+$/.test(host))
      throw Error("Enter a hostname like example.com, without a URL, port or path.");
    const headers = { "Content-Type": "application/json" };
    if (hosted) {
      progress.textContent = "Completing browser check…";
      headers["X-Website-Token"] = await websiteToken(signal, trace, challenge);
    }
    signal.throwIfAborted();
    progress.textContent = "Retrieving the certificate chain from " + host + "…";
    return lookupJSON("Certificate chain", "/ct-api/website", {
      method: "POST", headers, body: JSON.stringify({ Host: host }),
      signal, cache: "no-store", referrerPolicy: "same-origin",
    }, trace);
  }
  issuerView.bindWebsite(websiteChain);
  const drawer = $("certificateDrawer");
  const inspect = $("inspectCertificate");
  const picker = $("chainCertificate");
  let certificates = [], certificateSource = "";
  function toggleCertificate(open, focus = true) {
    drawer.hidden = !open;
    inspect.setAttribute("aria-expanded", String(open));
    if (open) {
      for (const row of picker.children) {
        if (row.firstElementChild.checked) row.scrollIntoView({ block: "nearest" });
      }
    }
    if (focus) (open ? $("closeCertificate") : inspect).focus({ preventScroll: true });
  }
  inspect.onclick = () => toggleCertificate(drawer.hidden);
  $("closeCertificate").onclick = () => toggleCertificate(false);
  picker.onchange = ({ target }) => {
    drawCertificate(Number(target.value));
    target.closest("label")?.scrollIntoView({ block: "nearest" });
  };

  function setCertificates(items, source) {
    certificates = items || [];
    certificateSource = source;
    inspect.hidden = !certificates.length;
    $("chainPicker").hidden = certificates.length < 2;
    // Only indent a supplied bundle when it follows issuer order.
    const ordered = source === "website" || certificates.slice(1).every((parent, i) => {
      const issuer = certificates[i].Issuer;
      return parent.IsCA && issuer.DistinguishedName &&
        issuer.DistinguishedName === parent.Subject.DistinguishedName;
    });
    picker.innerHTML = certificates.map((cert, i) => {
      const depth = ordered ? certificates.length - i - 1 : 0;
      const name = esc(certificateLabel(cert));
      return `<label data-depth="${depth}">
        <input type="radio" name="chainMember" value="${i}" ${i ? "" : "checked"}>
        <svg class="glyph" width="19" height="19" aria-hidden="true"><use href="#glyph-cert" /></svg>
        <span title="${name}">${name}</span>
        ${cert.trustAnchor ? (cert.Root ? "<small>Root</small>" : "<small>Parent CA</small>") : ""}
      </label>`;
    }).reverse().join("");
    for (const row of picker.children) {
      row.style.setProperty("--depth", row.dataset.depth);
    }
    if (certificates.length) drawCertificate(0);
  }
  function siteCertificates(site, fallback) {
    const path = site.Certificates || fallback;
    return site.TrustAnchor && path?.length
      ? [...path, { ...site.TrustAnchor, trustAnchor: true }] : path;
  }
  function drawCertificate(index) {
    const cert = certificates[index];
    if (!cert) return;
    $("certificateFields").innerHTML = certificateMarkup(cert, certificateSource, index);
    $("certificateBody").scrollTop = 0;
  }
  function showChain(site) {
    const chain = issuerView.remember(site);
    inspect.hidden = false;
    const when = new Date(site.Retrieved).toLocaleString();
    const fallback = site.Certificates?.length ? "" :
      `<ol>${(site.Subjects || []).map(subject => `<li>${esc(subject)}</li>`).join("")}</ol>`;
    $("websiteChain").innerHTML = `<p>Verified TLS chain · ${esc(site.Host)}<br>Retrieved ${esc(when)}</p>
      ${fallback}
      <a download="${esc(site.Host)}.pem" href="data:application/x-pem-file;base64,${esc(site.Certificate)}">Save PEM chain</a>
      <small>Excludes the trusted root</small>
      ${chain ? '<button class="issuerLink" type="button" data-explore-chain>View in Issuers ' + ctGlyph("next", 14) + '</button>' : ""}`;
    $("websiteChain").onclick = event => {
      if (!event.target.closest("[data-explore-chain]")) return;
      issuerView.remember(site);
      dialog.close();
      $("issuers").click();
      ($("issuers").offsetWidth ? $("issuers") : $("sectionChoice")).focus();
    };
  }
  async function payload() {
    if (mode === "hash") {
      const Hash = $("locateHash").value.trim();
      if (!id.value.trim() || !Hash)
        throw Error("Choose a log and enter the Merkle leaf hash.");
      const q = { Hash, LogID: id.value.trim() };
      if (!$("locateIndexLabel").hidden) {
        const v = $("locateIndex").value;
        if (!v || !Number.isSafeInteger(+v) || +v < 0)
          throw Error("Enter the static log’s leaf index.");
        q.Index = +v;
      }
      return q;
    }
    const file = pem.hidden ? fileInput.files[0] : null,
      text = pem.value.trim();
    if (!file && !text) throw Error("Paste a certificate or choose a file.");
    return {
      Certificate: await encode(file, text),
      Issuer: await encode($("issuerFile").files[0]),
    };
  }
  async function renderResults(data, controller) {
    sightings = data.Results;
    rememberSightings(sightings);
    const confirmed = sightings.filter(s => s.Proof && s.Entry);
    const verified = confirmed.length;
    const first = confirmed[0]?.Entry;
    const anchor = mode === "hash" ? first : {
      Fingerprint: data.Fingerprint || first?.Fingerprint,
      IssuanceHash: data.IssuanceHash || first?.IssuanceHash,
    };
    const summary = anchor?.Fingerprint && await activity.measure("Match sightings", "Local certificate index", async row => {
      const result = await sightingSummary(null, anchor, null, confirmed);
      if (result.unavailable) {
        row.status = "Unavailable";
        row.failed = true;
      }
      return result;
    }, "results");
    if (controller.signal.aborted) return;
    const list = $("lookupEntries");
    $("lookupTimeline").hidden = !summary?.items.length;
    if (summary?.items.length) {
      timeline = new AbortController();
      renderTimeline(list, $("lookupCoverage"), $("lookupProofCount"), summary, timeline, item => {
        locateReturn = {
          id: item.target.raw.log_id, index: item.record.Index, leaf: item.record.LeafHash,
          position: summary.items.indexOf(item),
        };
        dialog.close();
        visitLogEntry(item.target, item.record, item.proof);
        $("entry").scrollIntoView({ block: "nearest" });
      }, activity);
    }
    setCertificates(data.Certificates, mode === "hash" ? first?.Kind : mode);
    if ($("websiteChain").innerHTML) inspect.hidden = false;
    const subject = data.Subject || "";
    const name = certificates.length ? certificates[0].Subject.CommonName
      : data.CommonName || subject.match(/(?:^|,)CN=([^,]+)/)?.[1];
    const organization = data.Organization?.join(" · ");
    $("lookupSubject").textContent = mode === "hash"
      ? (certificates.length ? certificateLabel(certificates[0]) : first?.Names?.[0] || first?.Subject || "Merkle leaf")
      : name || certificates[0]?.DNS?.[0] || first?.Names?.[0] || organization || "Certificate";
    review.show(data, mode === "hash", mode === "website" ? $("websiteName").value.trim() : "", logs);
    $("lookupOrganization").hidden = !organization || organization === $("lookupSubject").textContent;
    $("lookupOrganization").textContent = organization || "";
    $("lookupSummary").className = verified && verified === sightings.length ? "allVerified" : "";
    $("lookupSummary").textContent =
      mode === "hash"
        ? verified
          ? "Inclusion verified"
          : "Inclusion not verified"
        : !sightings.length ? "No embedded timestamps in this certificate"
        : verified +
          " of " +
          sightings.length +
          (sightings.length === 1 ? " embedded timestamp" : " embedded timestamps") +
          " verified";
    const rows = sightings.filter(s => !s.Proof).map(s => {
      const log = logs.find((l) => l.raw.log_id === s.LogID);
      const title = esc(log?.raw.description || "Unknown log");
      const needsIssuer =
        mode === "certificate" &&
        s.Error?.startsWith("Add the issuing certificate");
      const state = needsIssuer ? "pending" : "unverified";
      const icon = needsIssuer ? "M10 5v5l3 2" : "M10 6v5m0 3v.1";
      const marker = `<svg class="resultMark" aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="8.2"/><path d="${icon}"/></svg>`;
      let detail,
        action = "";
      if (needsIssuer) {
        const replace = issuer.files.length > 0;
        detail = data.Issuer
          ? "Choose the issuing certificate for " + esc(data.Issuer) + "."
          : replace
            ? "Choose the certificate that signed this one."
            : "Needs the issuing certificate.";
        action = `<button data-issuer>${replace ? "Replace issuer" : "Add issuer"}…</button>`;
      } else {
        detail = `<details><summary>Not verified</summary><p>${esc(proofProblem(s.Error))}</p>${log ? "" : "<code>" + esc(s.LogID) + "</code>"}</details>`;
      }
      return `<li class="${state}">${marker}<strong>${title}</strong>${action}<div class="resultDetail">${detail}</div></li>`;
    });
    results.innerHTML =
      (rows.length ? `<h4 class="lookupPending">Unresolved logs</h4><ul>${rows.join("")}</ul>` : "") +
      (!certificates.length && subject && subject !== "CN=" + name
        ? `<details class="resultDigest"><summary>Full certificate subject</summary><code>${esc(subject)}</code></details>`
        : "") +
      (!certificates.length && data.Fingerprint
        ? `<details class="resultDigest"><summary>Certificate fingerprint · SHA-256</summary><code>${esc(data.Fingerprint)}</code></details>`
        : "");
    status.textContent = "";
    showResults(true);
  }
  $("cancelLookup").onclick = () => {
    reset();
    run.focus();
  };
  run.onclick = async () => {
    if (request) {
      reset();
      return;
    }
    reset();
    const controller = (request = new AbortController());
    const trace = (activity = lookupActivity(mode));
    run.textContent = "Cancel";
    status.textContent = "Preparing lookup…";
    try {
      const site = mode === "website" ? await websiteChain(controller.signal, trace) : null;
      const body = site ? { Certificate: site.Certificate } : await payload();
      if (request !== controller) return;
      status.textContent = proofRequestText(mode !== "hash");
      let data;
      try {
        data = await requestLocation(body, controller.signal, trace);
      } catch (error) {
        if (!site || controller.signal.aborted) throw error;
        setCertificates(siteCertificates(site), "website");
        showChain(site);
        $("lookupSubject").textContent = site.Host;
        $("lookupSummary").textContent = "TLS chain retrieved. " + proofProblem(error.message);
        status.textContent = "";
        showResults(true);
        return;
      }
      if (request !== controller) return;
      if (site) {
        showChain(site);
        data.Certificates = siteCertificates(site, data.Certificates);
      }
      await renderResults(data, controller);
    } catch (error) {
      if (request === controller) status.textContent = mode === "website" ? error.message : proofProblem(error.message);
    } finally {
      if (request === controller) {
        trace.finish();
        request = null;
        run.textContent = "Locate";
      }
    }
  };
  dialog.onkeydown = (event) => {
    if (
      event.key === "Enter" &&
      event.target.tagName === "INPUT" &&
      event.target.type !== "file" && event.target.type !== "radio"
    ) {
      event.preventDefault();
      run.click();
    }
  };
  results.onclick = (event) => {
    if (event.target.closest("[data-issuer]")) issuer.click();
  };
})();

async function requestLocation(body, signal, activity) {
  return lookupJSON(activity?.finished ? "Additional proof check" : "CT inclusion checks", "/ct-api/locate", {
    method: "POST",
    referrerPolicy: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
  }, activity);
}

// Calls and retries belong to a phase. Only the website path needs TLS.
function lookupSteps(mode, phase, failed = false) {
  const steps = [
    ["source", { website: "Website", certificate: "Certificate", hash: "Leaf hash" }[mode]],
    ...(mode === "website" ? [["chain", "TLS chain"]] : []),
    ["logs", "CT logs"],
    ["results", "Sightings"],
  ];
  const current = steps.findIndex(([id]) => id === phase);
  const rail = $("lookupSteps");
  const state = [mode, phase, failed].join("-");
  if (rail.getAttribute?.("data-step") === state) return;
  rail.hidden = phase === "source";
  rail.setAttribute("data-step", state);
  rail.innerHTML = steps.map(([, label], index) => {
    const done = index < current;
    const active = index === current;
    const marker = done
      ? '<svg class="glyph" width="15" height="15" viewBox="0 0 20 20"><path d="m4 10 4 4 8-8" stroke-width="2.4"/></svg>'
      : active && failed ? "!" : index + 1;
    return `<li class="${done ? "passed" : active && failed ? "stopped" : ""}"${active ? ' aria-current="step"' : ""}>
      <span aria-hidden="true">${marker}</span>${label}</li>`;
  }).join("");
}

// One browser timeline per lookup. Server offsets use the server's own clock.
function lookupActivity(mode) {
  const panel = $("lookupActivity"), rows = [];
  const origin = performance.now();
  const list = $("activityRows");
  const stage = $("activityStage");
  const target = $("activityTarget");
  const cancel = $("cancelLookup");
  const defaultTarget = mode === "website" ? $("websiteName").value.trim() : "";
  const toggle = $("toggleRequests");
  const lookupId = hosted ? crypto.randomUUID() : null;
  const copy = $("copyLookupId");
  $("lookupId").textContent = lookupId || "";
  copy.textContent = "Copy";
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(lookupId);
      if (!disposed) copy.textContent = "Copied";
    } catch {
      if (!disposed) copy.textContent = "Select ID to copy";
    }
  };
  let reviewing = false;
  function showRequests(open) {
    reviewing = open;
    if (open && !$("certificateDrawer").hidden) $("closeCertificate").click();
    list.hidden = !open;
    $("lookupReference").hidden = !open || !lookupId;
    $("locateForm").className = open ? "showRequests" : "";
    toggle.setAttribute("aria-expanded", String(open));
    $("requestLabel").textContent = !open ? "All requests"
      : elapsed == null ? "Live view" : $("lookupResults").hidden ? "Return to lookup" : "Show sightings";
    $("locateForm").scrollTop = 0;
  }
  toggle.onclick = () => {
    showRequests(!reviewing);
    if (reviewing) {
      list.scrollTop = elapsed == null ? list.scrollHeight : 0;
      list.focus({ preventScroll: true });
    } else toggle.focus({ preventScroll: true });
  };
  $("locateInputs").hidden = true;
  $("locateForm").scrollTop = 0;
  cancel.hidden = false;
  panel.className = "isLive";
  let timer, disposed = false, elapsed, phase = "source";
  showRequests(false);
  const duration = ms => ms < 1 ? "<1 ms" : ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(2) + " s";
  function tick() {
    $("activityTime").textContent = duration(elapsed ?? performance.now() - origin) + (elapsed == null ? "" : " total");
  }
  const successful = call => ["200", "Verified", "Resolved", "Passed"].includes(call.Status);
  const progress = {
    "DNS lookup": "Resolving hostname…",
    "TLS handshake": "Verifying the TLS chain…",
    "Signed tree head": "Reading the signed tree head…",
    "Checkpoint": "Reading the log checkpoint…",
    "Inclusion proof": "Fetching the inclusion proof…",
    "Log entry": "Reading the log entry…",
    "Entry tile": "Reading certificate entries…",
    "Hash tile": "Fetching hashes for the proof…",
    "Certificate chain": "Retrieving the certificate chain…",
    "CT inclusion checks": "Checking log inclusion…",
    "Additional proof check": "Checking another proof…",
    "Match sightings": "Matching certificate sightings…",
    "Browser check": "Waiting for browser verification…",
    "Browser check settings": "Preparing browser verification…",
    "Load Turnstile": "Loading Turnstile…",
  };
  function isScreening(call) {
    return call.Method === "GET" && call.Target.startsWith("https://family.cloudflare-dns.com/dns-query?");
  }
  function callName({ Method, Target }) {
    const url = Method === "GET" ? new URL(Target) : null;
    const path = url?.pathname || "";
    if (isScreening({ Method, Target })) return "DNS filter · " + url.searchParams.get("type");
    return path.endsWith("/get-sth") ? "Signed tree head"
      : path.endsWith("/get-proof-by-hash") ? "Inclusion proof"
      : path.endsWith("/get-entries") ? "Log entry"
      : path.endsWith("/checkpoint") ? "Checkpoint"
      : path.includes("/tile/data/") ? "Entry tile"
      : url ? "Hash tile" : Method === "POST" ? "Turnstile validation"
      : Method === "TLS" ? "TLS handshake" : "DNS lookup";
  }
  function render() {
    if (disposed) return;
    if (panel.hidden !== false) {
      panel.hidden = false;
      cancel.focus({ preventScroll: true });
    }
    tick();
    const follow = list.scrollHeight - list.scrollTop - list.clientHeight < 36;
    const running = rows.findLast(row => row.ms == null);
    const current = running?.calls.findLast(call => call.Status === "Running");
    const operation = current ? callName(current) : running?.title;
    const done = elapsed != null;
    const results = done && !$("lookupResults").hidden;
    lookupSteps(mode, results ? "results" : phase, done && !results);
    const destination = current?.Target || running?.target || "";
    const log = current?.Method === "GET" ? logs.find(l => {
      const base = l.raw.monitoring_url || l.raw.url;
      return base && destination.startsWith(base);
    }) : null;
    const title = current && isScreening(current) ? "Checking website policy…" : progress[operation] || operation || (elapsed == null ? "Finishing lookup…" : "Lookup activity");
    if (stage.textContent !== title) stage.textContent = title;
    target.textContent = log?.raw.description || (current?.Method === "GET"
      ? new URL(destination).hostname : defaultTarget || destination);
    target.hidden = !operation || !target.textContent;
    panel.className = running || !done ? "isLive" : "isComplete";
    $("liveCall").hidden = done && !running;
    if (running) {
      const route = running.target.match(/^(GET|POST) (.+)$/);
      const method = current?.Method || route?.[1] || "";
      $("callMethod").textContent = method;
      $("callMethod").hidden = !method;
      const endpoint = $("callEndpoint");
      const value = current?.Target || route?.[2] || running.target;
      if (endpoint.textContent !== value) {
        endpoint.textContent = value;
        endpoint.title = value;
        endpoint.scrollLeft = 0;
      }
    }
    const calls = rows.flatMap(row => row.calls);
    const recent = calls.findLast(call => call.Status !== "Running");
    const previous = rows.findLast(row => row.ms != null);
    $("lastCall").textContent = recent
      ? [callName(recent), recent.Status, duration(recent.DurationMS)].join(" · ")
      : previous ? [previous.title, previous.cached ? "Cache hit" : previous.status, duration(previous.ms)].join(" · ")
      : "Waiting for the first response…";
    const reads = calls.filter(call => call.Method === "GET" && !isScreening(call)).length;
    const failed = calls.some(call => call.Status !== "Running" && !successful(call)) || rows.some(r => r.failed);
    $("activitySummary").textContent = [
      rows.some(r => r.cached) && "Cached chain",
      reads > 0 && reads + (reads === 1 ? " log request" : " log requests"),
      failed && "Failed call",
    ].filter(Boolean).join(" · ");
    list.innerHTML = rows.map(row => {
      const span = Math.max(1, ...row.calls.map(c => c.StartMS == null ? 0 : c.StartMS + c.DurationMS));
      const children = row.calls.map(call => {
        const { Method, Target, Status, DurationMS, StartMS } = call;
        const ok = successful(call);
        const label = callName(call);
        const active = Status === "Running";
        return `<li><div class="callLine"><strong>${label}</strong>
          <span class="${active ? "callActive" : ok ? "" : "callFailed"}">${esc(Status)}</span>
          <time>${active ? "…" : esc(duration(DurationMS))}</time></div>
          <code>${esc(Method)} ${esc(Target)}</code>
          ${StartMS == null || active ? "" : `<small>Start ${StartMS < 1 ? "0 ms" : "+" + esc(duration(StartMS))}
            <svg aria-hidden="true" width="100%" height="4"><rect rx="2" x="${100 * StartMS / span}%" width="${Math.max(0.6, 100 * DurationMS / span)}%" height="4"/></svg>
          </small>`}</li>`;
      }).join("");
      return `<li><div class="callLine"><strong>${esc(row.title)}</strong>
        <span class="${row.failed ? "callFailed" : ""}">${esc(row.status)}</span>
        <time>${row.ms == null ? "…" : esc(duration(row.ms))}</time></div>
        ${row.target ? `<code>${esc(row.target)}</code>` : ""}
        ${row.cached ? "<small>Cached chain · No new TLS connection to the site</small>" : ""}
        ${children ? `<ol>${children}</ol>` : ""}</li>`;
    }).join("");
    if (follow) list.scrollTop = list.scrollHeight;
  }
  return {
    lookupId,
    refresh: render,
    get reviewing() { return reviewing; },
    get finished() { return elapsed != null; },
    async measure(title, target, task, step = "chain") {
      if (elapsed == null) phase = step;
      const row = { title, target, status: "Running", calls: [] };
      rows.push(row);
      const start = performance.now();
      if (!disposed && elapsed == null) timer ??= setInterval(tick, 200);
      render();
      try {
        const result = await task(row);
        if (row.status === "Running") row.status = "Done";
        return result;
      } catch (error) {
        row.failed = true;
        for (const call of row.calls)
          if (call.Status === "Running") call.Status = "Interrupted";
        if (row.status === "Running") row.status = "Failed";
        throw error;
      } finally {
        row.ms = performance.now() - start;
        render();
      }
    },
    finish() {
      elapsed = performance.now() - origin;
      clearInterval(timer);
      if (!disposed) {
        cancel.hidden = true;
        $("locateInputs").hidden = !$("lookupResults").hidden;
        showRequests(reviewing);
        if (rows.length) render();
        if (!reviewing && $("lookupResults").hidden) $("runLocate").focus({ preventScroll: true });
      }
    },
    dispose() {
      disposed = true;
      showRequests(false);
      toggle.onclick = copy.onclick = null;
      $("lookupId").textContent = "";
      clearInterval(timer);
      panel.hidden = true;
      $("locateInputs").hidden = false;
      $("activityRows").innerHTML = "";
    },
  };
}

async function lookupJSON(title, path, options, activity) {
  async function read(row) {
    const response = await ctFetch(path, options, activity?.clearance);
    row.status = response.status ? "HTTP " + response.status : response.ok ? "Done" : "Failed";
    const check = response.headers?.get("X-CT-Turnstile");
    if (check) {
      const [status, ms] = check.split(",");
      row.calls.push({ Method: "POST", Target: "https://challenges.cloudflare.com/turnstile/v0/siteverify", Status: status, DurationMS: Number(ms) });
    }
    if (response.status === 404)
      throw Error("Restart CT Explorer to enable certificate lookup.");
    if (!response.ok && !response.headers?.get("Content-Type")?.includes("application/json"))
      throw Error(await response.text());
    const streamed = response.headers?.get("Content-Type")?.startsWith("application/x-ndjson");
    const offset = row.calls.length;
    const data = streamed ? await readLookupStream(response, ({ ID, Call }) => {
      row.calls[offset + ID] = Call;
      activity?.refresh();
    }) : await response.json();
    row.calls.splice(offset, row.calls.length, ...(data.Calls || []));
    row.cached = data.Cached;
    if (data.Error) {
      row.status = "Failed";
      throw Error(data.Error);
    }
    if (!response.ok) throw Error(row.status);
    return data;
  }
  if (activity?.lookupId) {
    options.headers = { ...options.headers, "X-CT-Lookup-ID": activity.lookupId };
  }
  if (activity && options.method === "POST") options.headers.Accept = "application/x-ndjson";
  if (!activity) return read({ calls: [] });
  const step = path === "/ct-api/locate" ? "logs" : "chain";
  return activity.measure(title, (options.method || "GET") + " " + path, read, step);
}

// Network chunks can split a UTF-8 character or contain several frames.
async function readLookupStream(response, update) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const frame = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (frame.Result) return frame.Result;
        update(frame);
      }
    }
    throw Error("Lookup interrupted. Try again.");
  } finally {
    reader.releaseLock();
  }
}

function certificateLabel(cert) {
  return cert.Subject.CommonName || cert.DNS?.[0] || cert.Subject.Organization?.[0] ||
    cert.Subject.DistinguishedName || "Unnamed certificate";
}

function certificateMarkup(cert, certificateSource, index) {
  const field = (label, value, mono = false) => {
    const text = Array.isArray(value) ? value.join(", ") : value;
    if (!text) return "";
    return `<dt>${label}</dt><dd${mono ? ' class="monoValue"' : ""}>${esc(text)}</dd>`;
  };
  const group = (title, body) => body
    ? `<details><summary>${title}</summary><dl>${body}</dl></details>` : "";
  const identity = name => field("Common name", name.CommonName) +
    field("Organization", name.Organization) + field("Unit", name.Unit) +
    field("Locality", name.Locality) + field("Region", name.Province) +
    field("Country", name.Country) + field("Full name", name.DistinguishedName);
  const names = [["DNS", cert.DNS], ["IP", cert.IP], ["Email", cert.Email], ["URI", cert.URI]]
    .flatMap(([label, values]) => (values || []).map(value => field(label, value)));
  const stamp = value => date(value) + " · " + new Date(value).toISOString().slice(11, 19) + " UTC";
  const validity = Date.now() < Date.parse(cert.From) ? "Not yet valid"
    : Date.now() > Date.parse(cert.Until) ? "Expired" : "Within validity period";
  const issuerName = cert.Issuer.CommonName || cert.Issuer.DistinguishedName;
  const kind = cert.trustAnchor ? "Server trust anchor" : cert.IsCA ? "CA certificate" : index ? "Additional certificate" : "Leaf certificate";
  const origin = certificateSource === "Precertificate" ? "Supplementary precertificate"
    : certificateSource === "Certificate" ? "Logged certificate"
    : certificateSource === "website" ? kind + " · TLS chain" : kind + " · Supplied";
  return `
    <div class="certificateName">
      <svg class="glyph" width="34" height="34" aria-hidden="true"><use href="#glyph-cert" /></svg>
      <div><strong>${esc(certificateLabel(cert))}</strong><p>${origin}</p></div>
    </div>
    <dl class="certOverview">
      ${field("Issued by", issuerName)}
      ${field("Valid from", stamp(cert.From))}
      ${field("Valid until", stamp(cert.Until))}
      ${field("Date status", validity)}
      ${field("Serial (hex)", cert.Serial, true)}
    </dl>
    ${group("Subject", identity(cert.Subject))}
    ${group("Issuer", identity(cert.Issuer))}
    ${group("Alternative names · " + names.length, names.join(""))}
    ${group("Key and signature", field("Version", "X.509 v" + cert.Version) +
      field("Public key", cert.PublicKey) + field("Signature", cert.Signature))}
    ${group("SHA-256 fingerprints", field("Certificate", cert.Fingerprint, true) +
      field("Public key (SPKI)", cert.PublicKeyHash, true))}
    ${certificateSource === "Precertificate" ? "<p>Inclusion covers the logged leaf. These fields come from the supplementary precertificate.</p>" : ""}`;
}
