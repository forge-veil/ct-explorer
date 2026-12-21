"use strict";

// Self-contained illustrations. Only fixed labels and example data go into SVG.
function guideCanvas(dark, gradient, description) {
  const paper = dark ? "#2d313a" : "#ffffff",
    bar = dark ? "#404654" : "#eff2f7",
    ink = dark ? "#f7f9ff" : "#192435",
    muted = dark ? "#c1c8d6" : "#536278",
    accent = dark ? "#64b6ff" : "#006bef",
    selection = dark ? "#204779" : "#e1efff",
    line = dark ? "#535968" : "#dce2ef";
  const rect = (x, y, w, h, r = 6, fill = paper) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
  const label = (x, y, str, size = 14, weight = 450, color = ink) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}">${str}</text>`;
  const path = (d, color = muted, w = 1.7) =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dot = (x, y, r, c) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  const lights =
    dot(0, 0, 4, "#ff625b") +
    dot(13, 0, 4, "#ffbd30") +
    dot(26, 0, 4, "#25c640");
  const group = (x, y, items) =>
    `<g transform="translate(${x} ${y})">${items}</g>`;
  const lock = path("M4 9V6a5 5 0 0 1 10 0v3M2 9h14v10H2zM9 13v2", ink);
  const certificate = (x, y, scale = 1) =>
    `<g transform="translate(${x} ${y}) scale(${scale})">${rect(0, 0, 36, 28, 4, "#2195f8")}${path("M6 7h24M6 12h14M6 17h9", "#fff", 2)}<path d="M21 21l-1 15 6-4 6 4-1-15" fill="#f29926"/>${dot(26, 21, 7, "#ffcc50")}${dot(26, 21, 4, "#ffedb6")}</g>`;
  const panel = (x, y, w, h) =>
    rect(x, y + 4, w, h, 12, "#15295322") + rect(x, y, w, h, 12);
  const title = (name) =>
    panel(28, 12, 364, 174) +
    group(46, 30, lights) +
    label(106, 35, name, 14, 600) +
    path("M29 46h362", line, 1);
  let mark = "";
  function focus(x, y, w, h, r = 7) {
    const px = x + w - 9,
      py = y + h - 6;
    mark = `<g fill="none" stroke="${accent}"><rect class="focusGlow" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" stroke-width="10" opacity=".2"/><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" stroke-width="2.5"/></g>
    <g transform="translate(${px} ${py}) rotate(-15)"><path d="M0 0v24l6-6 5 10 5-3-5-10h9z" fill="#131722" stroke="white" stroke-linejoin="round" stroke-width="1.8"/></g>`;
    return rect(x, y, w, h, r, selection);
  }
  function render(art) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 200" role="img" aria-label="${description}" font-family="-apple-system, BlinkMacSystemFont, system-ui, sans-serif">
  <defs><linearGradient id="${gradient}" x2="1" y2="1"><stop stop-color="${dark ? "#293b53" : "#e3f1ff"}"/><stop offset="1" stop-color="${dark ? "#354c70" : "#bfd8fa"}"/></linearGradient></defs>
  ${rect(0, 0, 420, 200, 0, "url(#" + gradient + ")")}${art}${mark}</svg>`;
  }

  return {
    paper,
    bar,
    ink,
    muted,
    accent,
    selection,
    line,
    rect,
    label,
    path,
    dot,
    lights,
    group,
    lock,
    certificate,
    panel,
    title,
    focus,
    render,
  };
}

function exportIllustration(scene, browser, dark) {
  const {
    paper,
    bar,
    ink,
    muted,
    accent,
    selection,
    line,
    rect,
    label,
    path,
    dot,
    lights,
    group,
    lock,
    certificate,
    panel,
    title,
    focus,
    render,
  } = guideCanvas(
    dark,
    "guideSky",
    "Example of the highlighted browser control",
  );
  let art = "";
  const chrome = browser === "chrome",
    firefox = browser === "firefox",
    edge = browser === "edge";
  const siteIcon = chrome
    ? path(
        "M2 5h3m6 0h5M2 14h6m6 0h2M11 5a3 3 0 1 0-6 0 3 3 0 1 0 6 0M14 14a3 3 0 1 0-6 0 3 3 0 1 0 6 0",
        ink,
      )
    : firefox
      ? path("M9 1L17 4v5q0 7-8 10Q1 16 1 9V4zM9 4v11", ink)
      : lock;
  if (["site", "secure", "valid", "more"].includes(scene)) {
    const first = scene === "site",
      secure = scene === "secure",
      more = scene === "more";
    art =
      panel(14, 14, 392, 170) +
      rect(14, 14, 392, 52, 12, bar) +
      rect(14, 52, 392, 14, 0, bar) +
      path("M42 32l-8 8 8 8M34 40h18M81 34a8 8 0 1 0 1 10M81 29v7h-7") +
      rect(97, 23, 294, 34, 17) +
      (first ? focus(101, 24, 32, 32, 16) : "") +
      group(108, 30, siteIcon) +
      label(147, 45, "example.com", 15) +
      rect(38, 93, 133, 13, 5, bar) +
      rect(38, 120, 336, 7, 3, bar) +
      rect(38, 137, 296, 7, 3, bar) +
      rect(38, 154, 223, 7, 3, bar);
    if (!first) {
      art +=
        rect(86, 59, 292, 117, 12, "#15295323") +
        panel(87, 60, 290, 113) +
        label(
          105,
          87,
          secure ? "example.com" : "Connection security",
          15,
          600,
        ) +
        path("M352 76l9 9m0-9-9 9");
      if (secure) {
        art +=
          focus(98, 99, 264, 36) +
          group(110, 107, lock) +
          label(
            142,
            122,
            firefox ? "Connection secure" : "Connection is secure",
            14,
            550,
          ) +
          path("M341 112l5 5-5 5", accent) +
          label(
            112,
            157,
            firefox ? "Permissions" : "Site settings",
            13,
            400,
            muted,
          );
      } else {
        art += label(105, 110, "Connection is secure", 13, 450, muted);
        if (edge) art += focus(317, 115, 38, 33) + certificate(326, 122, 0.56);
        else
          art +=
            focus(98, 118, 258, 33) +
            (more ? "" : certificate(110, 125, 0.55)) +
            label(
              more ? 110 : 139,
              140,
              more ? "More site information" : "Certificate is valid",
              14,
              550,
            ) +
            path("M331 132h9v9m0-9-10 10", accent);
      }
    }
  } else if (scene === "details" || scene === "export") {
    art =
      title("Certificate Viewer") +
      label(55, 70, "General", 13, 500, muted) +
      (scene === "details"
        ? focus(122, 51, 78, 27)
        : rect(122, 51, 78, 27, 6, selection)) +
      label(139, 70, "Details", 13, 600, accent) +
      label(51, 98, "Certificate hierarchy", 13, 550) +
      path("M58 110v20h14", muted, 1.3) +
      certificate(68, 105, 0.42) +
      label(90, 117, "Issuing CA", 13) +
      rect(76, 121, 184, 21, 4, selection) +
      certificate(83, 124, 0.4) +
      label(104, 136, "example.com", 13, 550) +
      (scene === "export"
        ? focus(281, 139, 89, 28)
        : rect(281, 139, 89, 28, 6, bar)) +
      label(302, 158, "Export…", 13, 560, accent);
  } else if (scene === "chain") {
    art =
      title("Save certificate") +
      label(48, 75, "Name", 13, 500, muted) +
      rect(106, 55, 264, 29, 6, bar) +
      label(117, 74, "example.com.pem", 14) +
      label(48, 107, "Format", 13, 500, muted) +
      rect(106, 88, 264, 28, 6, bar) +
      label(117, 107, "Select file type", 13, 450, muted) +
      path("M347 100l5 5 5-5") +
      focus(44, 124, 322, 36) +
      path("M56 141l5 5 9-10", accent, 2.4) +
      label(80, 146, "Base-64 encoded ASCII, certificate chain", 13, 550);
  } else if (scene === "pageInfo") {
    art =
      title("Page Info") +
      rect(50, 57, 317, 27, 6, bar) +
      label(68, 75, "General", 13) +
      label(149, 75, "Permissions", 13) +
      label(276, 75, "Security", 13, 620, accent) +
      certificate(56, 103, 1.45) +
      label(128, 113, "example.com", 16, 600) +
      focus(125, 126, 174, 32) +
      label(143, 147, "View Certificate", 15, 550);
  } else if (scene === "pem") {
    art =
      title("Certificate · example.com") +
      label(49, 75, "Miscellaneous", 17, 600) +
      path("M49 87h313", line, 1) +
      label(49, 119, "Download", 13, 500, muted) +
      label(157, 119, "PEM (cert)", 14, 500, accent) +
      focus(247, 98, 118, 32) +
      label(263, 119, "PEM (chain)", 14, 600, accent);
  } else if (scene === "safari") {
    art =
      rect(0, 0, 420, 32, 0, bar) +
      label(33, 22, "Safari", 15, 680) +
      label(108, 22, "File      Edit      View      History", 14) +
      panel(21, 33, 298, 143) +
      label(40, 60, "About Safari") +
      label(40, 88, "Settings…") +
      path("M35 101h270", line, 1) +
      focus(31, 112, 276, 36) +
      label(43, 135, "Connection Security Details…", 15, 550);
  } else if (scene === "show") {
    art =
      title("Connection Security") +
      group(57, 77, lock) +
      label(99, 92, "example.com", 17, 600) +
      label(99, 114, "Your connection is secure.", 14, 400, muted) +
      focus(50, 131, 175, 31) +
      label(68, 152, "Show Certificate", 15, 540);
  } else if (scene === "siteFile" || scene === "issuerFile") {
    const issuer = scene === "issuerFile";
    art =
      panel(14, 14, 266, 170) +
      rect(25, issuer ? 25 : 52, 243, 26, 5, selection) +
      certificate(34, 30, 0.46) +
      label(59, 43, "Issuing CA", 14, issuer ? 620 : 450) +
      path("M41 50v15h12") +
      certificate(60, 57, 0.46) +
      label(85, 70, "example.com", 14, issuer ? 450 : 620) +
      path("M25 88h240", line, 1) +
      focus(31, 101, 61, 58) +
      certificate(40, 109, 1.16) +
      label(109, 125, issuer ? "Issuing CA" : "example.com", 15, 550) +
      label(109, 145, "Certificate", 13, 400, muted) +
      `<path d="M97 109Q209 48 331 103" fill="none" stroke="${accent}" stroke-dasharray="5 5" stroke-width="2.5"/>` +
      path("M323 92l9 11-14 2", accent, 2.5) +
      rect(338, 77, 42, 52, 5, "#fff") +
      certificate(343, 87, 0.86) +
      label(321, 149, issuer ? "issuer.cer" : "site.cer", 14, 600);
  } else {
    const file = browser === "mobile" ? "Files" : "Downloads";
    art =
      title(file) +
      label(53, 72, "Name", 13, 500, muted) +
      focus(45, 83, 320, 49) +
      certificate(59, 93, 0.84) +
      label(
        107,
        113,
        browser === "safari" ? "site.cer" : "example.com.pem",
        16,
        600,
      ) +
      label(55, 157, "Certificate", 13, 400, muted);
  }
  return render(art);
}
