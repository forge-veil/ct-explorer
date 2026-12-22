"use strict";
// Shared by the browser index and Cloudflare date search.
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

globalThis.ctMatchesEntry = matchesEntry;
