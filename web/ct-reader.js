"use strict";
// Cloudflare checks the clearance cookie at the edge. The container bridge
// discards cookies. Never replay a request or an upload on a challenge.
class VerificationRequired extends Error {
  constructor() {
    super("Cloudflare requested an additional browser check.");
  }
}

class GatewayDenied extends Error {}

async function ctFetch(url, options, clearance) {
  const response = await fetch(url, {
    ...options,
    mode: "same-origin",
    credentials: "same-origin",
    redirect: "error",
  });
  let challenged = response.headers?.get("cf-mitigated") === "challenge";
  if (!challenged && (response.status === 403 || response.status === 503)) {
    const preview = (await response.clone?.()?.text())?.trimStart() || "";
    if (/^(?:<!doctype html|<html)\b/i.test(preview)) {
      challenged =
        /<title>\s*Just a moment|\/cdn-cgi\/challenge-platform\//i.test(
          preview,
        );
      if (!challenged)
        throw new GatewayDenied(
          "The gateway denied this request (HTTP " + response.status + ").",
        );
    }
  }
  if (!challenged) return response;
  if (clearance) {
    if (!options.signal?.aborted) clearance.hidden = false;
    throw new VerificationRequired();
  }
  if (document.getElementById("locate")?.open) {
    document.getElementById("lookupClearance").hidden = false;
    throw new VerificationRequired();
  }
  const dialog = document.getElementById("verifyBrowser");
  if (!dialog.open) {
    const verify = document.getElementById("verifyReload");
    verify.href = "/ct-api/browser-check";
    verify.onclick = () => dialog.close();
    document.getElementById("verifyLater").onclick = () => dialog.close();
    dialog.showModal();
  }
  throw new VerificationRequired();
}

const readEndpoints = new Map(
  ctSnapshot.operators.flatMap((op) =>
    [...(op.logs || []), ...(op.tiled_logs || [])].map((l) => [
      l.log_id,
      l.monitoring_url || l.url,
    ]),
  ),
);
function sourceURL(l, n, count) {
  const base = readEndpoints.get(l.raw.log_id);
  if (!base) return null;
  if (l.kind === "RFC 6962")
    return base + "ct/v1/get-entries?start=" + n + "&end=" + (n + count - 1);
  const parts = String(Math.floor(n / 256)).match(/.{1,3}(?=(?:.{3})*$)/g);
  return (
    base +
    "tile/data/" +
    parts
      .map(
        (part, i) =>
          (i === parts.length - 1 ? "" : "x") + part.padStart(3, "0"),
      )
      .join("/")
  );
}
async function requestEntries(l, n, count, file, report = () => {}, signal) {
  if (file && file.size > 8 * 1024 * 1024)
    throw Error("Choose a file up to 8 MiB.");
  const format = l.kind === "Static CT" ? "tile" : "json";
  const url = file
    ? `/ct-api/decode?format=${format}&index=${n}&count=${count}`
    : "/ct-api/entry/" +
      encodeURIComponent(l.raw.name) +
      "?index=" +
      n +
      (count > 1 ? "&count=" + count : "");
  const via = file ? "File import" : "CT API";
  report(via + " · Requesting\n" + url);
  let res;
  try {
    res = await ctFetch(url, {
      cache: "no-store",
      referrerPolicy: "same-origin",
      signal:
        signal && AbortSignal.any
          ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
          : AbortSignal.timeout(15000),
      ...(file && {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      }),
    });
  } catch (error) {
    if (error instanceof VerificationRequired) {
      report(error.message);
      throw error;
    }
    if (error instanceof GatewayDenied) throw error;
    const reason =
      error.name === "TimeoutError"
        ? "Timed out after 15 seconds"
        : "No readable HTTP response";
    report(via + " · " + reason + "\n" + url);
    throw Error(reason + ". Check that CT Explorer is running.");
  }
  report(via + " · HTTP " + res.status + "\n" + url);
  if (res.status === 404)
    throw Error(
      "No bundled endpoint for this log. Open a saved response instead.",
    );
  if (!res.ok) {
    const reason =
      (await res.text()).trim().slice(0, 120) || "HTTP " + res.status;
    const error = Error(
      file
        ? reason
        : reason + ". Check the log and index, or open a saved response.",
    );
    error.retrySingle =
      !file &&
      /^(Log returned HTTP (400|413|416|422)|Source unavailable|Invalid entry response)$/.test(
        reason,
      );
    throw error;
  }
  try {
    const result = await res.json();
    return Array.isArray(result) ? result : [result];
  } catch {
    throw Error("CT API returned unreadable JSON.");
  }
}

async function readableEnd(log, signal) {
  const tiled = log.kind === "Static CT";
  let size = log.info.final_tree_head?.tree_size;
  if (size == null) {
    const url = "/ct-api/head/" + encodeURIComponent(log.raw.name);
    const response = await ctFetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      cache: "no-store",
    });
    if (!response.ok) throw Error("Tree head unavailable");
    const raw = await response.text();
    size = tiled ? Number(raw.split("\n")[1]) : JSON.parse(raw).tree_size;
  }
  if (!Number.isSafeInteger(size) || size < 0)
    throw Error("No readable tree size");
  return tiled ? Math.floor(size / 256) * 256 : size;
}

async function recentRange(log, signal) {
  const end = await readableEnd(log, signal);
  if (!end) throw Error(log.kind === "Static CT" ? "No completed tile" : "Empty log");
  return [Math.max(0, end - 32), end];
}
