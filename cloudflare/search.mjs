import "../web/ct-match.js";

const pageSize = 40;
const live = "ct-index/v1/";
const history = "ct-history/v1/days/";
const invalid = () => new Response("Invalid date search", { status: 400 });

// Query text stays out of URLs and logs. The browser precomputes which
// terms match a log's directory fields. No client input supplies R2 keys.
export async function searchDay(bucket, request) {
  const length = Number(request.headers.get("Content-Length"));
  if (!length || length > 32768) return invalid();
  let q;
  try {
    q = await request.json();
  } catch {
    return invalid();
  }
  const { day, terms, mode, scope, cursor } = q || {};
  if (
    typeof day !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day ||
    !Array.isArray(terms) ||
    !terms.length ||
    terms.length > 12 ||
    terms.some((t) => typeof t !== "string" || !t.trim() || t.length > 256) ||
    !["", "current", "cert", "precert"].includes(mode) ||
    !scope ||
    typeof scope !== "object" ||
    Array.isArray(scope) ||
    Object.values(scope).some(
      (n) => !Number.isInteger(n) || n < 0 || n >= 2 ** terms.length,
    ) ||
    (cursor != null && (typeof cursor !== "string" || cursor.length > 160))
  )
    return invalid();

  const start = Date.parse(day);
  const prefix = history + day + "/";
  const [list, catalog] = await Promise.all([
    bucket.list({ prefix }),
    bucket.get(live + "catalog.json"),
  ]);
  const ids = catalog ? (await catalog.json()).snapshots : [];
  const keys = ids
    .filter((id) => +id >= start && +id < start + 86400000)
    .map((id) => live + id + ".json");
  for (const { key } of list.objects)
    if (key.endsWith(".json.gz")) keys.push(key);
  if (list.truncated || keys.length > 512)
    return new Response("Day too large", { status: 503 });

  const seen = new Map(),
    filters = new Map();
  let scanned = 0,
    total = 0,
    missing = 0,
    results = [];
  const trim = () => {
    results.sort((a, b) =>
      a.order < b.order ? 1 : a.order > b.order ? -1 : 0,
    );
    results.length = Math.min(results.length, pageSize);
  };
  function scan(id, rows) {
    if (!Object.hasOwn(scope, id)) return;
    if (!seen.has(id)) {
      seen.set(id, new Set());
      filters.set(
        id,
        terms.filter((_, i) => !(scope[id] & (1 << i))),
      );
    }
    const indices = seen.get(id);
    for (const row of rows) {
      if (indices.has(row.Index)) continue;
      indices.add(row.Index);
      scanned++;
      if (
        (mode === "cert" && row.Kind !== "Certificate") ||
        (mode === "precert" && row.Kind !== "Precertificate")
      )
        continue;
      if (!globalThis.ctMatchesEntry(row, filters.get(id))) continue;
      total++;
      const order =
        String(Date.parse(row.Timestamp) || 0).padStart(13, "0") +
        "/" +
        id +
        "/" +
        String(row.Index).padStart(16, "0");
      if (cursor && order >= cursor) continue;
      // Return just the title, position, timestamp and matched field values.
      const reasons = [];
      globalThis.ctMatchesEntry(row, filters.get(id), (...match) =>
        reasons.push(match),
      );
      const { Index, Kind, Timestamp, Issuer } = row;
      results.push({
        order,
        id,
        reasons,
        row: {
          Index,
          Kind,
          Timestamp,
          Issuer,
          Names: [row.Names?.[0] || row.Subject || Kind],
        },
      });
      if (results.length >= pageSize * 2) trim();
    }
  }
  let next = 0;
  async function reader() {
    while (next < keys.length) {
      const key = keys[next++];
      const item = await bucket.get(key);
      if (!item) {
        missing++;
        continue;
      }
      if (key.startsWith(history)) {
        const sample = await new Response(
          item.body.pipeThrough(new DecompressionStream("gzip")),
        ).json();
        scan(sample.ID, sample.Rows);
      } else {
        for (const page of (await item.json()).pages) scan(page.id, page.rows);
      }
    }
  }
  await Promise.all([reader(), reader(), reader()]);
  trim();
  return Response.json(
    { scanned, total, missing, results },
    { headers: { "Cache-Control": "no-store" } },
  );
}
