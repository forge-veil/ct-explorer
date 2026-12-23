import { issuerDay, searchDay } from "./search.mjs";
import { instanceName, readIndex } from "./snapshots.mjs";
const site = "https://ct-explorer.app";
const uploads = new Map([
  ["/ct-api/history", ["application/json", 32768]],
  ["/ct-api/website", ["application/json", 1024]],
  ["/ct-api/locate", ["application/json", 2 << 20]],
  ["/ct-api/evidence", ["application/json", 8 << 20]],
  ["/ct-api/decode", ["application/octet-stream", 8 << 20]],
]);

function reject(status, message, headers = {}) {
  return new Response(message, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

const lookupID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// Only fixed labels reach logs. Paths and query values can contain user input.
const activities = new Map([
  ["head", "read_log_head"],
  ["entry", "browse_entries"],
  ["locate", "locate_certificate"],
  ["website", "check_website"],
  ["website-config", "load_website_settings"],
  ["index", "load_index"],
  ["issuers", "browse_issuer_history"],
  ["history", "search_history"],
  ["decode", "decode_import"],
  ["evidence", "verify_evidence"],
  ["list", "load_directory"],
  ["apple-list", "load_apple_directory"],
  ["browser-check", "browser_check"],
]);

function activity(url, operation) {
  if (operation === "index") {
    if (url.searchParams.has("days")) return "list_sample_dates";
    if (url.searchParams.has("snapshot")) return "load_snapshot";
  }
  if (operation === "page") return "visit_home";
  return activities.get(operation) || operation;
}

export async function route(request, env) {
  const start = Date.now();
  const url = new URL(request.url);
  const path = url.pathname;
  const api = path.startsWith("/ct-api/");
  const name = api && path.split("/")[2];
  const operation = api ? (activities.has(name) ? name : "other")
    : path === "/" ? "page" : "asset";
  const requestId = crypto.randomUUID();
  // A lookup can span several requests. The browser ID is only a grouping
  // hint, never a credential or rate-limit key. Always mint the request ID here.
  const candidate = request.headers.get("X-CT-Lookup-ID");
  const lookupId = lookupID.test(candidate) ? candidate : requestId;
  const fields = { requestId, lookupId, operation };
  const report = (event, extra = {}) => console.log({ event, ...fields, ...extra });
  const upstream = new Request(request);
  upstream.headers.set("X-CT-Request-ID", requestId);
  upstream.headers.set("X-CT-Lookup-ID", lookupId);
  const response = await handle(upstream, env, report);
  // Preserve streaming. This measures time to response headers, not proof completion.
  if (api || operation === "page" || !response.ok) {
    report("request.response", {
      clientIp: request.headers.get("CF-Connecting-IP") || "unknown",
      activity: activity(url, operation),
      status: response.status,
      headersMs: Date.now() - start,
    });
  }
  if (!api) return response;
  const result = new Response(response.body, response);
  result.headers.set("X-CT-Request-ID", requestId);
  result.headers.set("X-CT-Lookup-ID", lookupId);
  return result;
}

async function handle(request, env, report) {
  function deny(status, reason, message) {
    report("request.rejected", { status, reason });
    return reject(status, message);
  }
  const url = new URL(request.url);
  if (url.origin !== site)
    return deny(403, "origin", "HTTPS required on ct-explorer.app.");
  if (url.pathname.startsWith("/internal/")) return deny(404, "internal", "Not found.");
  const { headers, method } = request;
  const origin = headers.get("Origin");
  const upload = uploads.get(url.pathname);
  if (upload ? method !== "POST" : !["GET", "HEAD"].includes(method))
    return deny(405, "method", "Unsupported method.");
  if (url.pathname.startsWith("/ct-api/")) {
    const source = headers.get("Sec-Fetch-Site");
    if (
      (origin !== null && origin !== site) ||
      (upload && origin !== site) ||
      (source && source !== "same-origin" && source !== "none")
    )
      return deny(403, "cross_origin", "Use CT Explorer on ct-explorer.app.");
  }
  if (upload) {
    if (headers.get("Content-Type") !== upload[0])
      return deny(415, "content_type", "Unexpected upload type.");
    if (Number(headers.get("Content-Length")) > upload[1])
      return deny(413, "size", "Upload too large.");
  }
  const website = url.pathname === "/ct-api/website";
  const limiter = website ? env.SITE_READS : upload ? env.UPLOADS : env.READS;
  const client = headers.get("CF-Connecting-IP") || "unknown";
  try {
    const { success } = await limiter.limit({
      key: "ct-explorer.app:" + client,
    });
    if (!success) {
      report("rate_limit.rejected", { bucket: website ? "website" : upload ? "upload" : "read" });
      return reject(429, "Rate limit reached. Retry in one minute.", {
        "Retry-After": "60",
      });
    }
    if (url.pathname === "/ct-api/browser-check")
      return new Response("CT Explorer can be reached. Return to the original tab and retry your request.", {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    if (website || url.pathname === "/ct-api/website-config") {
      const start = Date.now();
      function failed(reason, status = 403, upstreamStatus) {
        const durationMs = Date.now() - start;
        report("turnstile.failed", { reason, durationMs, status, upstreamStatus });
        return reject(status, status === 403 ? "Website check failed. Retry the lookup."
          : "Website lookup unavailable. Use Certificate to upload or paste a PEM chain.",
          reason === "configuration" || reason === "token" ? {} : { "X-CT-Turnstile": "Failed," + durationMs });
      }
      if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY || !env.WEBSITE)
        return failed("configuration", 503);
      if (!website)
        return Response.json({ sitekey: env.TURNSTILE_SITE_KEY }, { headers: { "Cache-Control": "no-store" } });
      const token = headers.get("X-Website-Token");
      if (!token || token.length > 2048) return failed("token");
      let response, check;
      try {
        response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
          method: "POST",
          body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: client }),
          // Workers before 2026-12-22 reject "error" before sending the POST.
          // Never forward the verification secret to a redirect destination.
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
        });
        if (response.status >= 300 && response.status < 400)
          return failed("redirect", 503, response.status);
        if (!response.ok) return failed("upstream", 503, response.status);
        check = await response.json();
      } catch (error) {
        const reason = error?.name === "TimeoutError" ? "timeout" : response ? "response" : "fetch";
        return failed(reason, 503, response?.status);
      }
      if (check?.success !== true) return failed("invalid");
      if (check.action !== "website") return failed("action");
      if (check.hostname !== url.hostname) return failed("hostname");
      const durationMs = Date.now() - start;
      report("turnstile.passed", { durationMs });
      headers.delete("X-Website-Token");
      const result = await env.WEBSITE.getByName(instanceName(env, "website")).fetch(request);
      const copy = new Response(result.body, result);
      copy.headers.set("X-CT-Turnstile", "Passed," + durationMs);
      return copy;
    }
    if (url.pathname === "/ct-api/issuers")
      return env.CT_INDEX ? await issuerDay(env.CT_INDEX, url) : reject(503, "No archive");
    if (url.pathname === "/ct-api/history")
      return env.CT_INDEX ? await searchDay(env.CT_INDEX, request) : reject(503, "No archive");
    if (url.pathname === "/ct-api/index" && env.CT_INDEX)
      return await readIndex(env.CT_INDEX, url);
    return await env.EXPLORER.getByName(instanceName(env, "production")).fetch(request);
  } catch {
    report("request.failed", { status: 503 });
    return reject(503, "CT Explorer is temporarily unavailable.", {
      "Retry-After": "10",
    });
  }
}
