import { readIndex } from "./snapshots.mjs";
const site = "https://ct-explorer.app";
const uploads = new Map([
  ["/ct-api/locate", ["application/json", 2 << 20]],
  ["/ct-api/decode", ["application/octet-stream", 8 << 20]],
]);

function reject(status, message, headers = {}) {
  return new Response(message, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export async function route(request, env) {
  const url = new URL(request.url);
  if (url.origin !== site)
    return reject(403, "HTTPS required on ct-explorer.app.");
  if (url.pathname.startsWith("/internal/")) return reject(404, "Not found.");
  const { headers, method } = request;
  const origin = headers.get("Origin");
  const upload = uploads.get(url.pathname);
  if (upload ? method !== "POST" : !["GET", "HEAD"].includes(method))
    return reject(405, "Unsupported method.");
  if (url.pathname.startsWith("/ct-api/")) {
    const source = headers.get("Sec-Fetch-Site");
    if (
      (origin !== null && origin !== site) ||
      (upload && origin !== site) ||
      (source && source !== "same-origin" && source !== "none")
    )
      return reject(403, "Use CT Explorer on ct-explorer.app.");
  }
  if (upload) {
    if (headers.get("Content-Type") !== upload[0])
      return reject(415, "Unexpected upload type.");
    if (Number(headers.get("Content-Length")) > upload[1])
      return reject(413, "Upload too large.");
  }
  const limiter = upload ? env.UPLOADS : env.READS;
  const client = headers.get("CF-Connecting-IP") || "unknown";
  try {
    const { success } = await limiter.limit({
      key: "ct-explorer.app:" + client,
    });
    if (!success)
      return reject(429, "Rate limit reached. Retry in one minute.", {
        "Retry-After": "60",
      });
    if (url.pathname === "/ct-api/index" && env.CT_INDEX)
      return await readIndex(env.CT_INDEX, url);
    return await env.EXPLORER.getByName("production").fetch(request);
  } catch {
    return reject(503, "CT Explorer is temporarily unavailable.", {
      "Retry-After": "10",
    });
  }
}
