// Only the scheduled Worker calls the collector RPC. Public requests can
// read the catalog and completed batches, never submit content or R2 keys.
// A running Durable Object container retains its startup image. Keep one
// shared instance per deployment SHA, including scheduled collection.
export function instanceName(env, role) {
  return env.CT_REVISION ? role + "-" + env.CT_REVISION : role;
}

const prefix = "ct-index/v1/";
const catalog = prefix + "catalog.json";
const keep = 7 * 24;
const day = 86400000;

// One closing observation per UTC day. Keep a baseline for 365 daily deltas.
function dailyHistory(prior, runs, now) {
  const cutoff = (Math.floor(now / day) - 366) * day;
  const daily = Object.create(null);
  for (const [id, points] of Object.entries(prior || {})) {
    const kept = points.filter(([at]) => at >= cutoff);
    if (kept.length) daily[id] = kept;
  }
  for (const run of runs) {
    for (const [id, head] of Object.entries(run.heads)) {
      if (head.at < cutoff) continue;
      const points = daily[id] ||= [];
      const last = points.at(-1);
      if (last && last[0] >= head.at) continue;
      if (last && Math.floor(last[0] / day) === Math.floor(head.at / day)) points.pop();
      points.push([head.at, head.size]);
    }
  }
  return daily;
}
const key = (id) => prefix + id + ".json";
const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

export async function readIndex(bucket, url) {
  if (url.searchParams.has("days")) {
    const [live, archive] = await Promise.all([bucket.get(catalog), bucket.get("ct-history/v1/progress.json")]);
    const days = new Set();
    if (live) for (const id of (await live.json()).snapshots)
      days.add(new Date(+id).toISOString().slice(0,10));
    if (archive) for (const [day, count] of Object.entries((await archive.json()).days || {}))
      if (count) days.add(day);
    return Response.json([...days].sort().reverse(), { headers });
  }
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
  const start = Date.now();
  try {
    await publish(id, env, start);
  } catch (error) {
    console.error({ event: "snapshot.failed", jobId: id, durationMs: Date.now() - start });
    throw error;
  }
}

async function publish(id, env, start) {
  const bucket = env.CT_INDEX;
  const previous = await bucket.get(catalog);
  const prior = previous ? await previous.json() : {};
  const history = prior.snapshots || [];
  if (history.length && history[0] >= id) return;
  const instance = env.EXPLORER.getByName(instanceName(env, "production"));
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
    const data = JSON.stringify({ pages, heads });
    await bucket.put(key(id), data);
    const snapshots = [id, ...history].slice(0, keep);
    const priorRuns = prior.headHistory ||
      (history[0] && prior.heads ? [{ id: history[0], heads: prior.heads }] : []);
    const headHistory = [...priorRuns, { id, heads: heads || {} }].filter(
      (run) => snapshots.includes(run.id),
    );
    const state = {
      daily: dailyHistory(prior.daily, prior.daily ? headHistory.slice(-1) : headHistory, Number(id)),
      missed: batch.missed || [],
      headHistory,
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
    console.log({ event: "snapshot.published", jobId: id, records, failed, total, polls: attempt + 1, durationMs: Date.now() - start });
    return;
  }
  throw Error("CT collection timed out");
}
