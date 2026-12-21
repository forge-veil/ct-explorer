// Only the scheduled Worker calls the collector RPC. Public requests can
// read the catalog and completed batches, never submit content or R2 keys.
const prefix = "ct-index/v1/";
const catalog = prefix + "catalog.json";
const keep = 28;
const key = (id) => prefix + id + ".json";
const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

export async function readIndex(bucket, url) {
  const id = url.searchParams.get("snapshot");
  if (id !== null && !/^\d{13}$/.test(id))
    return new Response("Invalid snapshot", { status: 400 });
  const object = await bucket.get(id ? key(id) : catalog);
  if (object) return new Response(object.body, { headers });
  if (id) return new Response("Snapshot expired", { status: 404 });
  return Response.json(
    { snapshots: [], running: false, total: 0 },
    { headers },
  );
}

export async function refresh(event, env) {
  const id = String(event.scheduledTime);
  if (!/^\d{13}$/.test(id)) throw Error("Invalid schedule time");
  const bucket = env.CT_INDEX;
  const previous = await bucket.get(catalog);
  const history = previous ? (await previous.json()).snapshots : [];
  if (history.length && history[0] >= id) return;
  const instance = env.EXPLORER.getByName("production");
  for (let attempt = 0; attempt < 110; attempt++) {
    const response = await instance.collect(id);
    if (response.status === 202) {
      await response.body?.cancel();
      await scheduler.wait(5000);
      continue;
    }
    if (!response.ok) throw Error("CT collection failed: " + response.status);
    const batch = await response.json();
    const { total, done, failed, records, heads, pages } = batch;
    if (!records || done !== total || !pages?.length)
      throw Error("Empty or incomplete CT collection");
    // Never store certificate bytes or supplementary data.
    for (const page of pages)
      for (const row of page.rows) {
        delete row.DER;
        delete row.Leaf;
      }
    const data = JSON.stringify({ pages });
    await bucket.put(key(id), data);
    const snapshots = [id, ...history].slice(0, keep);
    const state = {
      snapshots,
      total,
      done,
      failed,
      records,
      heads,
      running: false,
    };
    // Commit the catalog last so failed collections leave the old index readable.
    const published = await bucket.put(catalog, JSON.stringify(state), {
      onlyIf: new Headers(
        previous ? { "If-Match": previous.httpEtag } : { "If-None-Match": "*" },
      ),
    });
    if (!published) throw Error("CT catalog changed during refresh");
    // Also reclaim data left by an interrupted publish or a prior failed delete.
    const live = new Set(snapshots.map(key));
    const listed = await bucket.list({ prefix });
    const expired = listed.objects
      .map((o) => o.key)
      .filter(
        (k) =>
          /^\d{13}\.json$/.test(k.slice(prefix.length)) &&
          k < key(id) &&
          !live.has(k),
      );
    if (expired.length) await bucket.delete(expired);
    console.log("CT snapshot published", { id, records, failed, total });
    return;
  }
  throw Error("CT collection timed out");
}
