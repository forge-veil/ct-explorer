import { DurableObject } from "cloudflare:workers";
import { route } from "./route.mjs";

import { advance } from "./backfill.mjs";
import { refresh, instanceName } from "./snapshots.mjs";

async function scheduled(event, env) {
  try {
    await refresh(event, env);
  } finally {
    if (env.CT_BACKFILL_ENABLED === "true")
      await env.EXPLORER.getByName("history-control-v1").wakeHistory();
  }
}
export default { fetch: route, scheduled };

// One named instance shares the Go concurrency limits across callers.
export class Explorer extends DurableObject {
  starting;
  tlsOnly = false;

  constructor(ctx, env) {
    super(ctx, env);
    if (ctx.container.running) {
      ctx.blockConcurrencyWhile(() =>
        ctx.container.setInactivityTimeout(300000),
      );
    }
  }

  async ready() {
    const container = this.ctx.container;
    if (!container.running || this.starting) {
      this.starting ??= this.start(container).finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    }
    return container.getTcpPort(8080);
  }

  async wakeHistory() {
    const storage = this.ctx.storage;
    if ((await storage.get("history"))?.queue.length === 0) return;
    if ((await storage.getAlarm()) == null) await storage.setAlarm(Date.now()+1000);
  }

  async alarm() {
    if (this.env.CT_BACKFILL_ENABLED !== "true" || this.tlsOnly) return;
    const runner = this.env.EXPLORER.getByName(instanceName(this.env, "history"));
    await advance(this.ctx.storage, this.env.CT_INDEX, job => runner.sampleHistory(job), Date.now());
  }

  async sampleHistory(job) {
    const port = await this.ready();
    const response = await port.fetch("http://container/internal/backfill", {
      method: "POST",
      headers: { "X-CT-Job": "backfill-v1" },
      body: JSON.stringify(job),
    });
    if (!response.ok) throw Error("History collector HTTP " + response.status);
    return response.json();
  }

  async collect(id) {
    const port = await this.ready();
    return port.fetch("http://container/internal/collect", {
      method: "POST",
      headers: { "X-CT-Job": id },
    });
  }

  async fetch(request) {
    const port = await this.ready();
    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    const upstream = new Request(url, request);
    // Never pass browser credentials or client-supplied forwarding headers.
    const allowed = new Set([
      "x-ct-request-id",
      "x-ct-lookup-id",
      "origin",
      "content-type",
      "sec-fetch-site",
      "accept",
    ]);
    for (const name of [...upstream.headers.keys()]) {
      if (!allowed.has(name)) upstream.headers.delete(name);
    }
    return port.fetch(upstream);
  }

  async start(container) {
    container.start({
      image: container.images.base,
      instance: "lite",
      enableInternet: true,
      env: this.tlsOnly ? { CT_HOSTED: "true", CT_TLS_ONLY: "true" } : { CT_HOSTED: "true" },
    });
    await container.setInactivityTimeout(300000);
    const port = container.getTcpPort(8080);
    for (let i = 0; i < 60; i++) {
      try {
        const res = await port.fetch("http://container/", {
          method: "HEAD",
          signal: AbortSignal.timeout(1000),
        });
        if (res.ok) return;
        await res.body?.cancel();
      } catch {
        // The container can be running before Go has opened its listener.
      }
      await scheduler.wait(200);
    }
    throw new Error("CT Explorer startup timed out");
  }
}

// Separate instance, with only the TLS reader enabled in the Go process.
export class Website extends Explorer {
  tlsOnly = true;
}
