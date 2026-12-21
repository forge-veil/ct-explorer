"use strict";
(() => {
  if (hosted)
    $("locatePrivacy").textContent =
      "Locate sends your input to ct-explorer.app for verification. Use public certificates only.";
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
  let mode = "certificate",
    request,
    sightings = [];
  function showResults(open) {
    $("locateInputs").hidden = open;
    $("lookupResults").hidden = !open;
    $("locateTitle").textContent = open
      ? "Lookup results"
      : "Locate certificate";
    dialog.scrollTop = 0;
    if (open) $("lookupSubject").focus();
  }
  $("editLookup").onclick = () => {
    reset();
    run.focus();
  };
  function reset() {
    if (!$("lookupResults").hidden) showResults(false);
    request?.abort();
    request = null;
    run.disabled = false;
    run.textContent = "Locate";
    status.textContent = "";
    results.innerHTML = "";
    sightings = [];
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
    if (!sightings.length) reset();
    dialog.showModal();
  };
  $("closeLocate").onclick = () => dialog.close();
  dialog.oncancel = (event) => {
    if (guide.hidden) return;
    event.preventDefault();
    toggleGuide(false);
    help.focus();
  };
  dialog.onclose = () => {
    if (!guide.hidden) toggleGuide(false);
    if (request) reset();
  };
  $("locateModes").onclick = (event) => {
    const button = event.target.closest("[data-mode]");
    if (!button || mode === button.dataset.mode) return;
    mode = button.dataset.mode;
    reset();
    for (const b of $("locateModes").children) {
      b.setAttribute("aria-pressed", String(b === button));
      $(b.dataset.mode + "Lookup").hidden = b !== button;
    }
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
    dialog.scrollTop = 0;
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
  dialog.oninput = (event) => {
    if (event.target !== browser && event.target !== issuer) reset();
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
  function renderResults(data) {
    sightings = data.Results;
    const verified = sightings.filter((s) => s.Proof).length;
    const subject = data.Subject || "";
    $("lookupSubject").textContent =
      mode === "hash"
        ? "Merkle leaf"
        : subject.replace(/^CN=([^,]+)$/, "$1") || "Certificate";
    $("lookupSummary").textContent =
      mode === "hash"
        ? verified
          ? "Inclusion verified"
          : "Inclusion not verified"
        : verified +
          " of " +
          sightings.length +
          (sightings.length === 1 ? " log entry" : " log entries") +
          " verified";
    const rows = sightings.map((s, i) => {
      const log = logs.find((l) => l.raw.log_id === s.LogID);
      const title = esc(log?.raw.description || "Unknown log");
      const needsIssuer =
        !s.Proof &&
        mode === "certificate" &&
        s.Error?.startsWith("Add the issuing certificate");
      const state = s.Proof
        ? "verified"
        : needsIssuer
          ? "pending"
          : "unverified";
      const icon = s.Proof
        ? "M6 10l3 3 5-6"
        : needsIssuer
          ? "M10 5v5l3 2"
          : "M10 6v5m0 3v.1";
      const marker = `<svg class="resultMark" aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="8.2"/><path d="${icon}"/></svg>`;
      let detail,
        action = "";
      if (s.Proof) {
        detail = `<span>Verified</span> · ${esc(s.Entry.Kind)} #${s.Proof.Index.toLocaleString("en-US")} · ${date(s.Entry.Timestamp)}`;
        if (log)
          action = `<button data-sighting="${i}" aria-label="View proof for ${title}">View proof<svg class="glyph" width="13" height="13" aria-hidden="true"><use href="#glyph-next"/></svg></button>`;
      } else if (needsIssuer) {
        const replace = issuer.files.length > 0;
        detail = data.Issuer
          ? "Choose the issuing certificate for " + esc(data.Issuer) + "."
          : replace
            ? "Choose the certificate that signed this one."
            : "Needs the issuing certificate.";
        action = `<button data-issuer>${replace ? "Replace issuer" : "Add issuer"}…</button>`;
      } else {
        detail = `<details><summary>Not verified</summary><p>${esc(s.Error || "No inclusion proof available.")}</p>${log ? "" : "<code>" + esc(s.LogID) + "</code>"}</details>`;
      }
      return `<li class="${state}">${marker}<strong>${title}</strong>${action}<div class="resultDetail">${detail}</div></li>`;
    });
    results.innerHTML =
      `<ul>${rows.join("")}</ul>` +
      (data.Fingerprint
        ? `<details class="resultDigest"><summary>Certificate fingerprint · SHA-256</summary><code>${esc(data.Fingerprint)}</code></details>`
        : "");
    status.textContent = "";
    showResults(true);
  }
  run.onclick = async () => {
    if (request) {
      reset();
      return;
    }
    reset();
    const controller = (request = new AbortController());
    run.textContent = "Cancel";
    status.textContent = "Checking signed tree heads and inclusion proofs…";
    try {
      const body = await payload();
      const response = await fetch("/ct-api/locate", {
        method: "POST",
        mode: "same-origin",
        referrerPolicy: "same-origin",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });
      if (response.status === 404)
        throw Error("Restart CT Explorer to enable certificate lookup.");
      if (!response.ok) throw Error(await response.text());
      const data = await response.json();
      if (request !== controller) return;
      renderResults(data);
    } catch (error) {
      if (request === controller) status.textContent = error.message;
    } finally {
      if (request === controller) {
        request = null;
        run.textContent = "Locate";
      }
    }
  };
  dialog.onkeydown = (event) => {
    if (
      event.key === "Enter" &&
      event.target.tagName === "INPUT" &&
      event.target.type !== "file"
    ) {
      event.preventDefault();
      run.click();
    }
  };
  results.onclick = (event) => {
    const button = event.target.closest("[data-sighting],[data-issuer]");
    if (button?.dataset.issuer !== undefined) {
      issuer.click();
      return;
    }
    if (!button) return;
    const s = sightings[button.dataset.sighting],
      l = logs.find((l) => l.raw.log_id === s.LogID);
    if (!l) return;
    dialog.close();
    op = familyScope = $("query").value = $("kind").value = "";
    if ($("state").value && $("state").value !== l.state)
      $("state").value = l.state;
    chosen = l.raw.name;
    analyzing = false;
    render();
    $("entryFilter").value = "";
    $("numbers").inspect(s.Entry, s.Proof);
    revealDetail();
    $("entry").scrollIntoView({ block: "nearest" });
  };
})();
