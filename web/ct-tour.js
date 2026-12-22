"use strict";

// A single fictional issuance ties the examples together. No log reads are
// needed to move through the tour, even when the explorer is offline.
function tourIllustration(scene, dark, operator = "") {
  const {
    render,
    rect,
    label,
    path,
    dot,
    certificate,
    focus,
    title,
    ink,
    muted,
    accent,
    line,
    bar,
    selection,
    paper,
  } = guideCanvas(dark, "tourSky", "Illustrated CT Explorer example");
  const text = (x, y, s) => label(x, y, s, 13, 500, muted);
  const rule = (x, y, w) => path("M" + x + " " + y + "h" + w, line, 1);
  const status = (x, y) => dot(x, y, 4, dark ? "#55d489" : "#149654");
  const arrow = (x, y) =>
    path("M" + x + " " + y + "h25m-6-6 6 6-6 6", accent, 2);
  const search = (x, y) =>
    `<g transform="translate(${x} ${y})"><circle cx="0" cy="0" r="6" fill="none" stroke="${accent}" stroke-width="2"/>${path("M5 5l5 5", accent, 2)}</g>`;
  let art = "";
  switch (scene) {
    case "welcome":
      art =
        title("Certificate Transparency") +
        certificate(57, 79, 1.55) +
        label(45, 158, "example.com", 13, 550) +
        arrow(133, 104) +
        rect(176, 61, 193, 95, 9, bar) +
        text(188, 82, "#41") +
        rect(233, 74, 91, 7, 3, line) +
        focus(184, 90, 176, 31) +
        label(193, 110, "#42", 13, 600, accent) +
        label(233, 110, "example.com", 14, 560) +
        text(188, 143, "#43") +
        rect(233, 135, 72, 7, 3, line);
      break;
    case "logs": {
      const name = operator || "All operators";
      const short = operator && name.length > 12 ? name.slice(0, 11) + "…" : name;
      art =
        title("Log directory") +
        rect(37, 53, 126, 123, 8, bar) +
        label(48, 73, "Filter by operator", 11, 600, muted) +
        (operator
          ? label(51, 95, "All operators", 13, 500, muted)
          : rect(51, 119, 68, 7, 3, line)) +
        focus(43, operator ? 104 : 80, 112, 29) +
        label(51, operator ? 123 : 99, esc(short), 13, 580, accent) +
        rect(51, 148, 80, 7, 3, line) +
        rect(182, 56, 121, 25, 7, selection) +
        label(193, 73, "Usable only", 13, 540, accent) +
        path("M284 67l4 4 4-4", accent) +
        status(189, 102) +
        label(202, 107, "Maple 2027 H1", 14, 540) +
        rule(183, 118, 184) +
        status(189, 138) +
        label(202, 143, "Maple 2027 H2", 14, 540);
      break;
    }
    case "views":
      art =
        title("Expiry windows") +
        rect(45, 55, 328, 34, 9, bar) +
        focus(49, 58, 89, 28) +
        label(73, 77, "Expiry", 14, 600, accent) +
        text(145, 77, "Activity") +
        text(218, 77, "Changes") +
        text(295, 77, "Analytics") +
        text(193, 111, "Jan") +
        text(275, 111, "Jul") +
        text(345, 111, "Dec") +
        label(52, 134, "Maple 2027 H1", 13, 550) +
        label(52, 161, "Maple 2027 H2", 13, 550) +
        rect(191, 124, 175, 9, 4, bar) +
        rect(191, 151, 175, 9, 4, bar) +
        rect(191, 124, 87, 9, 4, accent) +
        rect(279, 151, 87, 9, 4, accent);
      break;
    case "entry":
      art =
        title("Entries") +
        rect(47, 57, 105, 27, 7, bar) +
        label(58, 75, "#   42", 14, 540) +
        path("M136 65v8h-12m4-4-4 4 4 4") +
        rect(159, 57, 210, 27, 7, bar) +
        search(176, 69) +
        text(195, 75, "Filter") +
        focus(46, 95, 322, 47) +
        certificate(57, 103, 0.84) +
        label(102, 115, "example.com", 15, 600) +
        text(102, 132, "#42     Precertificate") +
        rect(55, 156, 16, 13, 3, bar) +
        rect(82, 158, 109, 8, 4, bar);
      break;
    case "tree":
      art =
        title("example.com  ·  #42") +
        rect(46, 53, 326, 29, 7, bar) +
        text(60, 72, "Overview") +
        text(155, 72, "Details") +
        focus(230, 54, 64, 26) +
        label(247, 72, "Tree", 13, 600, accent) +
        text(321, 72, "Raw") +
        path(
          "M210 98L132 125 90 157M132 125l42 32M288 125l-36 32m36-32 42 32",
          line,
          2.5,
        ) +
        path("M210 98l78 27-36 32", accent, 3) +
        dot(210, 98, 7, accent) +
        dot(132, 125, 7, accent) +
        dot(132, 125, 5, paper) +
        dot(288, 125, 7, accent) +
        rect(83, 150, 14, 14, 3, bar) +
        rect(167, 150, 14, 14, 3, bar) +
        rect(245, 150, 14, 14, 3, accent) +
        rect(323, 150, 14, 14, 3, accent) +
        rect(325, 152, 10, 10, 2, paper) +
        label(242, 179, "#42", 11, 600, accent);
      break;
    case "search":
      art =
        title("Search") +
        focus(47, 59, 324, 34, 11) +
        search(66, 74) +
        label(85, 81, "dns:", 15, 600, accent) +
        label(116, 81, "example.com", 15) +
        text(50, 116, "Indexed entries") +
        certificate(52, 130, 0.85) +
        rect(94, 125, 104, 21, 4, selection) +
        label(99, 140, "example.com", 14, 600) +
        text(99, 160, "Maple 2027 H1   ·   #42");
      break;
    case "locate":
      art =
        title("Locate certificate") +
        rect(47, 55, 326, 28, 14, bar) +
        rect(49, 57, 98, 24, 12, paper) +
        label(70, 74, "Website", 13, 600, accent) +
        text(178, 74, "Certificate") +
        text(287, 74, "Leaf hash") +
        text(50, 103, "Hostname") +
        focus(48, 110, 322, 31, 8) +
        path("M64 125h18m-9-9a9 9 0 1 0 .1 0m0 0q-8 9 0 18q8-9 0-18", muted, 1.4) +
        label(93, 131, "example.com", 14, 530) +
        rect(276, 151, 95, 25, 13, "#0867cf") +
        label(302, 168, "Locate", 13, 600, "#fff");
      break;
    case "sightings":
      art =
        title("Certificate sightings") +
        label(48, 69, "example.com", 16, 600) +
        text(48, 87, "2 of 2 timestamps verified") +
        path("M58 111v42", line, 2) +
        ["Maple 2027 H1", "Cedar 2027"].map((name, i) => {
          const y = 112 + i * 40;
          return dot(58, y, 9, "#148a50") +
            path("M54 " + y + "l3 3 5-6", "#fff", 2) +
            label(77, y, name, 13, 600) +
            text(77, y + 16, i ? "Entry #908" : "Entry #42") +
            (i ? "" : focus(258, y - 12, 112, 29)) +
            label(272, y + 7, "View proof ›", 13, 550, accent);
        }).join("");
      break;
    case "chain":
      art =
        title("Certificate details") +
        rect(46, 55, 328, 119, 9, bar) +
        path("M70 91v19h18m14 16v19h18", muted, 1.3) +
        certificate(59, 65, .6) +
        label(92, 81, "Example Root CA", 14, 550) +
        text(278, 81, "Trusted root") +
        certificate(91, 100, .6) +
        label(124, 116, "Example Issuing CA", 14, 550) +
        focus(118, 130, 244, 33) +
        certificate(124, 136, .6) +
        label(156, 151, "example.com", 14, 600, accent);
      break;
    case "analytics":
      art =
        title("Analytics") +
        focus(48, 56, 98, 29) +
        label(63, 75, "Observed", 14, 600, accent) +
        text(171, 75, "Estimated") +
        text(288, 75, "Indexed") +
        text(52, 109, "Entries by operator") +
        [0, 1, 2]
          .map(
            (i) =>
              rect(53, 120 + 18 * i, 76 - i * 11, 7, 3, bar) +
              rect(151, 120 + 18 * i, 211, 7, 3, bar) +
              rect(
                151,
                120 + 18 * i,
                [174, 111, 52][i],
                7,
                3,
                i === 0 ? accent : muted,
              ),
          )
          .join("");
      break;
  }
  return render(art);
}

// Pick a side that keeps the highlighted control clear. If neither horizontal
// side fits, constrain the scrolling card to the larger vertical opening.
function tourPlacement(box, w, h, width, height) {
  const margin = 12,
    gap = 22;
  const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
  const cx = (box.left + box.right) / 2,
    cy = (box.top + box.bottom) / 2;
  const space = {
    right: width - box.right - gap - margin,
    left: box.left - gap - margin,
    above: box.top - gap - margin,
    below: height - box.bottom - gap - margin,
  };
  const side =
    space.below >= h
      ? "below"
      : space.above >= h
        ? "above"
        : space.right >= w
          ? "right"
          : space.left >= w
            ? "left"
            : space.below >= space.above
              ? "below"
              : "above";
  const horizontal = side === "right" || side === "left";
  const room = horizontal ? height - 2 * margin : Math.max(0, space[side]);
  const cardHeight = Math.min(h, room);
  const x = horizontal
    ? side === "right"
      ? box.right + gap
      : box.left - gap - w
    : clamp(cx - w / 2, margin, width - margin - w);
  const y = horizontal
    ? clamp(cy - cardHeight / 2, margin, height - cardHeight - margin)
    : side === "below"
      ? box.bottom + gap
      : box.top - gap - cardHeight;
  const tip =
    clamp(
      horizontal ? cy - y : cx - x,
      22,
      (horizontal ? cardHeight : w) - 22,
    ) - 8;
  return { side, x, y, room, tip };
}

function tourSpotlight(dialog) {
  const app = $("explorer"),
    spot = $("tourSpot"),
    bubble = $("tourBubble"),
    card = $("tourCard");
  const selectors = {
    welcome: ["header h1", "header"],
    logs: ['#operators [aria-pressed="true"]', "#sidebar"],
    views: ["#logModes", "#ctLogs", "#sectionPicker"],
    entry: ["#indices"],
    tree: ['#entry [data-tab="Tree"]', "#browse .entryTitle", "#detail"],
    search: ["#query"],
    locate: ["#openLocate"],
    sightings: ["#openLocate"],
    chain: ["#openLocate"],
    analytics: ["#analytics", "#sectionPicker"],
  };
  let scene, observer, resize, frame, saved;
  function position() {
    if (!dialog.open) return;
    const width = dialog.clientWidth,
      height = dialog.clientHeight;
    let targets = [];
    for (const selector of selectors[scene]) {
      targets = Array.from(app.querySelectorAll(selector)).filter(
        (el) => el.offsetWidth > 0 && el.offsetHeight > 0,
      );
      if (targets.length) break;
    }
    if (!targets.length) targets = [$("windows")];
    const first = targets[0];
    first.scrollIntoView({
      block: width <= 800 && scene === "tree" ? "start" : "nearest",
      inline: "nearest",
      behavior: "instant",
    });
    if (width <= 800 && scene === "tree") window.scrollBy(0, -52);
    const rects = targets.map((el) => el.getBoundingClientRect());
    const box = {
      left: Math.max(4, Math.min(...rects.map((r) => r.left)) - 4),
      top: Math.max(4, Math.min(...rects.map((r) => r.top)) - 4),
      right: Math.min(width - 4, Math.max(...rects.map((r) => r.right)) + 4),
      bottom: Math.min(height - 4, Math.max(...rects.map((r) => r.bottom)) + 4),
    };
    // An empty inspector can span the full screen.
    if (first.id === "detail") box.bottom = Math.min(box.bottom, box.top + 100);
    const px = (n) => Math.round(n) + "px";
    Object.assign(spot.style, {
      left: px(box.left),
      top: px(box.top),
      width: px(box.right - box.left),
      height: px(box.bottom - box.top),
    });
    // Fit beside a tall Entries column, or above the stacked pane on phones.
    const sideRoom = Math.floor(Math.max(box.left, width - box.right) - 34);
    bubble.style.maxWidth =
      scene === "entry" && sideRoom >= 270 ? px(sideRoom) : "";
    bubble.style.removeProperty("--room");
    const place = tourPlacement(
      box,
      bubble.offsetWidth,
      bubble.offsetHeight,
      width,
      height,
    );
    bubble.dataset.side = place.side;
    bubble.style.setProperty("--room", px(place.room));
    bubble.style.setProperty("--tip", px(place.tip));
    bubble.style.left = px(place.x);
    bubble.style.top = px(place.y);
    dialog.setAttribute("data-moving", "");
  }
  function queue() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(position);
  }
  function start() {
    const scroll = [
      document.scrollingElement,
      ...app.querySelectorAll(
        "#sidebar,#rows,#detail,#indices,#numbers,#analyticsPanel,#issuerOutline,#issuerInfo",
      ),
    ];
    saved = {
      side: app.classList.contains("hide-side"),
      info: app.classList.contains("hide-info"),
      scroll: scroll
        .filter(Boolean)
        .map((el) => [el, el.scrollLeft, el.scrollTop]),
    };
    window.addEventListener("resize", queue);
    resize = new ResizeObserver(queue);
    resize.observe(app);
    resize.observe(card);
    observer = new MutationObserver(() => {
      if (scene === "tree") queue();
    });
    observer.observe($("detail"), { childList: true, subtree: true });
  }
  function move(id) {
    scene = id;
    app.classList.toggle("hide-side", saved.side && !["logs", "views", "analytics"].includes(scene));
    app.classList.toggle("hide-info", saved.info && scene !== "tree");
    app.toggleAttribute("data-tour-log", scene === "tree" || scene === "entry");
    card.scrollTop = 0;
    position();
  }
  function end() {
    window.removeEventListener("resize", queue);
    observer.disconnect();
    resize.disconnect();
    cancelAnimationFrame(frame);
    dialog.removeAttribute("data-moving");
    app.removeAttribute("data-tour-log");
    app.classList.toggle("hide-side", saved.side);
    app.classList.toggle("hide-info", saved.info);
    for (const [el, x, y] of saved.scroll) {
      el.scrollLeft = x;
      el.scrollTop = y;
    }
  }
  return { start, move, end };
}

(() => {
  const dialog = $("ctTour"),
    chapter = $("tourChapter"),
    next = $("tourNext"),
    back = $("tourBack"),
    image = $("tourImage"),
    steps = $("tourSteps");
  const guide = tourSpotlight(dialog);
  const key = "ct.tour.seen";
  const pages = [
    [
      "welcome",
      "Welcome",
      "What is Certificate Transparency?",
      "Certificate Transparency (CT) lets anyone see certificates issued for a domain. A site owner can spot an issuance they didn’t expect.",
      "Follow a fictional example.com certificate. Click the picture or highlight to continue, or use the arrow keys.",
    ],
    [
      "logs",
      "Directory",
      "Who runs a log?",
      "An operator runs one or more logs. Each log grows by adding entries at the end. Earlier entries keep their positions.",
      "Choose an operator to see its logs. The Usable only filter shows logs Chrome accepts for new submissions.",
    ],
    [
      "views",
      "Log views",
      "Which log fits our certificate?",
      "Our certificate expires in March 2027. Maple’s first log covers January through June, so its expiry window fits.",
      "Choose CT Logs for Expiry and Changes. Open Activity to see growth, or Issuers to browse certificate chains.",
    ],
    [
      "entry",
      "Entries",
      "Meet entry #42",
      "Maple recorded a precertificate for example.com before the issuer signed the final certificate. Its index, 42, is specific to this log.",
      "Entries start at zero. Use the # field to jump to an index, then open Details for the issuer and serial number.",
    ],
    [
      "tree",
      "Merkle tree",
      "Follow the leaf to the root",
      "The square for #42 is a leaf. Each circle combines two hashes. The root summarizes the entire log at a particular size.",
      "In Tree, move the slider toward Root. An inclusion proof uses the sibling hashes to reconstruct that root.",
    ],
    [
      "search",
      "Search",
      "What does Search cover?",
      "Search checks the log directory and indexed entries. A missing result can mean the certificate hasn’t been indexed yet.",
      "Try dns:example.com. Highlights show what matched. To check a specific certificate beyond the index, use Locate.",
    ],
    [
      "locate",
      "Locate",
      "Start with a hostname",
      "In Locate, choose Website and enter example.com. The server retrieves the certificate chain and checks the embedded signed certificate timestamps (SCTs).",
      "Each SCT is a log’s promise to include an entry. Follow the live requests, or choose Certificate to use a PEM file instead.",
    ],
    [
      "sightings",
      "Sightings",
      "One certificate, two logs",
      "Maple recorded our example at #42 and Cedar at #908. Each log has its own tree, so each sighting needs its own proof.",
      "Choose View proof to see how the entry reaches a signed tree root. Verified inclusion doesn’t establish that a website is safe.",
    ],
    [
      "chain",
      "Certificate chain",
      "Who signed the certificate?",
      "From Sightings, open Certificate → Details. The website’s leaf sits below its issuer. The trusted root at the top comes from the lookup server’s trust store.",
      "Select any certificate to inspect it. Choose View in Issuers to compare verified paths from this tab with chains submitted to CT logs.",
    ],
    [
      "analytics",
      "Analytics",
      "How much can we see?",
      "Observed tracks reported log sizes. Estimated samples entries on request. Indexed describes the entries available in this browser.",
      "Use the ⓘ beside Search for help with the current view. The compass beside the title replays this tour.",
    ],
  ];
  let step = 0;
  pages.forEach(([, name], i) =>
    chapter.add(
      new Option(i + 1 + " of " + pages.length + "   ·   " + name, String(i)),
    ),
  );
  steps.innerHTML = pages
    .map(
      ([, name], i) =>
        `<button data-tour="${i}" title="${name}" aria-label="Step ${i + 1}. ${name}"></button>`,
    )
    .join("");
  function draw(i) {
    step = i;
    const [scene, , heading, copy, tip] = pages[step],
      last = step === pages.length - 1;
    chapter.value = String(step);
    $("tourTitle").textContent = heading;
    $("tourCopy").textContent = copy;
    $("tourTip").textContent = tip;
    image.innerHTML = tourIllustration(
      scene,
      document.documentElement?.dataset?.appearance === "dark",
      op,
    );
    image.setAttribute(
      "aria-label",
      heading + ". " + (last ? "Finish tour" : "Next step"),
    );
    for (const [idx, button] of Array.from(steps.children).entries()) {
      if (idx === step) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    next.textContent = last ? "Done" : step ? "Next" : "Start tour";
    back.disabled = step === 0;
    $("skipTour").textContent = last ? "Open Help" : "Skip tour";
    if (!step && document.activeElement === back) next.focus();
    if (dialog.open) guide.move(scene);
  }
  function seen() {
    try {
      if (localStorage.getItem(key) === "1") return true;
    } catch {}
    try {
      return sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }
  function finish() {
    try {
      localStorage.setItem(key, "1");
    } catch {
      try {
        sessionStorage.setItem(key, "1");
      } catch {}
    }
    dialog.close();
    guide.end();
  }
  function start() {
    guide.start();
    draw(0);
    dialog.showModal();
    guide.move(pages[0][0]);
    next.focus({ preventScroll: true });
  }
  next.onclick = () => (step === pages.length - 1 ? finish() : draw(step + 1));
  image.onclick = $("tourSpot").onclick = next.onclick;
  back.onclick = () => {
    if (step) draw(step - 1);
  };
  $("skipTour").onclick = () => {
    finish();
    if (step === pages.length - 1) $("helpButton").click();
  };
  chapter.onchange = () => draw(Number(chapter.value));
  steps.onclick = (event) => {
    const button = event.target.closest("[data-tour]");
    if (button) draw(Number(button.dataset.tour));
  };
  dialog.oncancel = (event) => {
    event.preventDefault();
    finish();
  };
  dialog.onkeydown = (event) => {
    if (
      event.target === chapter ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing
    )
      return;
    if (!["ArrowRight", "ArrowLeft"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "ArrowLeft" && step) draw(step - 1);
    if (event.key === "ArrowRight" && step < pages.length - 1) draw(step + 1);
  };
  $("replayTour").onclick = () => {
    $("replayTour").focus();
    start();
  };
  if (!location.hash && !seen()) start();
})();
