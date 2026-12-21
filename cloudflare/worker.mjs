import { DurableObject } from "cloudflare:workers";
import { route } from "./route.mjs";

import { refresh } from "./snapshots.mjs";

export default { fetch: route, scheduled: refresh };

// One named instance shares the Go concurrency limits across callers.
export class Explorer extends DurableObject {
  starting;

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
      env: { CT_HOSTED: "true" },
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
