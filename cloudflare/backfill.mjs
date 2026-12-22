// One frozen three-calendar-month run. Store the cursor in the coordinator
// Durable Object, outside both the live catalog and its seven-day pruning.
const halfDay = 43200000;
const prefix = "ct-history/v1/";
const key = (name, start) =>
  prefix +
  "days/" +
  new Date(start).toISOString().slice(0, 10) +
  "/" +
  name +
  "/" +
  start +
  ".json.gz";
const safeName = /^[a-zA-Z0-9_-]{1,128}$/;
export function plan(time, logs) {
  const end = Math.floor(time / (2 * halfDay)) * 2 * halfDay;
  const d = new Date(end);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 0));
  const start = Date.UTC(
    last.getUTCFullYear(),
    last.getUTCMonth(),
    Math.min(d.getUTCDate(), last.getUTCDate()),
  );
  if (
    !logs?.length ||
    logs.some((l) => !safeName.test(l.Name) || !l.ID || !l.Operator)
  )
    throw Error("Invalid usable log list");
  const queue = logs.map((l) => ({ ...l, next: end - halfDay, retries: 0 }));
  return {
    start,
    end,
    queue,
    days: {},
    total: ((end - start) / halfDay) * logs.length,
    done: 0,
    failed: 0,
    rows: 0,
    bytes: 0,
    hours: 0,
    probes: 0,
  };
}

export async function advance(storage, bucket, collect, now) {
  const state = (await storage.get("history")) || plan(now, await collect({}));
  if (!state.queue.length) return;
  // Persist the exact window before any potentially interruptible reads.
  await storage.put("history", state);
  const operators = new Set(),
    jobs = [];
  state.queue = state.queue.filter((job) => {
    if (jobs.length === 3 || operators.has(job.Operator) || job.after > now)
      return true;
    operators.add(job.Operator);
    jobs.push(job);
    return false;
  });
  await Promise.all(
    jobs.map(async (job) => {
      const { Name, ID, next: Start } = job;
      try {
        const batch = await collect({ Name, Start });
        if (
          batch.ID !== ID ||
          batch.Start !== Start ||
          batch.Rows.length > 384 ||
          batch.Hours.length !== 12
        )
          throw Error("Unexpected history response");
        for (const row of batch.Rows) {
          delete row.DER;
          delete row.Leaf;
        }
        const data = new Response(JSON.stringify(batch)).body.pipeThrough(
          new CompressionStream("gzip"),
        );
        const compressed = await new Response(data).arrayBuffer();
        await bucket.put(key(Name, Start), compressed);
        const date = new Date(Start).toISOString().slice(0, 10);
        state.days[date] = (state.days[date] || 0) + batch.Rows.length;
        state.rows += batch.Rows.length;
        state.hours += batch.Hours.filter((n) => n > 0).length;
        state.probes += batch.Probes;
        state.bytes += compressed.byteLength;
      } catch {
        job.retries++;
        job.after = now + 60000 * 5 ** job.retries;
        console.warn({
          event: "history.retry",
          log: Name,
          start: Start,
          attempt: job.retries,
        });
        if (job.retries < 3) {
          state.queue.push(job);
          return;
        }
        await bucket.put(
          prefix + "failures/" + Name + "/" + Start + ".json",
          JSON.stringify({ Name, Start }),
        );
        state.failed++;
      }
      state.done++;
      job.next -= halfDay;
      job.retries = 0;
      if (job.next >= state.start) state.queue.push(job);
    }),
  );
  // Deterministic keys make retries after a crash idempotent.
  const { queue, ...progress } = state;
  await bucket.put(prefix + "progress.json", JSON.stringify(progress));
  await storage.put("history", state);
  const { days, ...metrics } = progress;
  console.log({
    event: queue.length ? "history.progress" : "history.complete",
    ...metrics,
  });
  if (queue.length) {
    const next = Math.min(...queue.map((j) => j.after || 0));
    await storage.setAlarm(Math.max(Date.now() + 5000, next));
  }
}
