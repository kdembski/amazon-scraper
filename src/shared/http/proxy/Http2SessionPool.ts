import type net from "node:net";
import _ from "lodash";
import { DirectBlockList } from "@/shared/http/proxy/DirectBlockList";
import { FreeProxyTracker } from "@/shared/http/proxy/FreeProxyTracker";
import { Http2Endpoint } from "@/shared/http/proxy/Http2Endpoint";
import { ShopConnector } from "@/shared/http/proxy/ShopConnector";
import type { Route } from "@/shared/http/http.types";
import type { DirectBlockOutcome } from "@/shared/metrics/metrics.types";

const PROXY_MAX_STREAMS = 1;
const PROXY_WINDOWS = { status: 64, body: 16 * 1024 };
const DIRECT_MAX_STREAMS = 100;
const MINUTE = 60 * 1000;

const BLOCK_RULE = {
  share: 0.2,
  window: 2 * MINUTE,
  span: 30 * 1000,
  minResponses: 100,
  blockTime: MINUTE,
};
const THROTTLE_RULE = {
  share: 0.95,
  window: 10 * MINUTE,
  span: 5 * MINUTE,
  minResponses: 100,
  blockTime: 15 * MINUTE,
};

export class Http2SessionPool {
  private endpoints = new Map<string, Http2Endpoint>();
  private directs = new Map<Route, Http2Endpoint>();

  constructor(
    onConnect: (socket: net.Socket, host: string, route: Route) => void,
    private blockList = new DirectBlockList(BLOCK_RULE),
    private throttleList = new DirectBlockList(THROTTLE_RULE),
    private freeProxies = new FreeProxyTracker(),
    private connector = new ShopConnector(onConnect)
  ) {}

  get(url: string) {
    let endpoint = this.endpoints.get(url);

    if (!endpoint) {
      endpoint = new Http2Endpoint(
        "proxy",
        (host, fingerprint, signal) =>
          this.connector.connect(host, "proxy", fingerprint, signal, url),
        PROXY_MAX_STREAMS,
        PROXY_WINDOWS
      );
      endpoint.on("free", (host: string) => this.freeProxies.markFree(url, host));
      this.endpoints.set(url, endpoint);
    }

    return endpoint;
  }

  getDirect(family: 4 | 6) {
    const key = this.getDirectKey(family);
    let endpoint = this.directs.get(key);

    if (!endpoint) {
      const created = new Http2Endpoint(
        key,
        (host, fingerprint, signal) =>
          this.connector.connect(host, key, fingerprint, signal),
        DIRECT_MAX_STREAMS
      );
      created.on("free", (host: string) => {
        if (this.isBlocked(key, host)) created.closeIdle(host);
      });
      this.directs.set(key, created);
      endpoint = created;
    }

    return endpoint;
  }

  isDirectBlocked(family: 4 | 6, host: string) {
    return this.isBlocked(this.getDirectKey(family), host);
  }

  takeLastFree(host: string, accept: (url: string) => boolean) {
    return this.freeProxies.takeLast(
      host,
      (url) => !!this.endpoints.get(url)?.hasIdle(host),
      accept
    );
  }

  // Counts a response of a direct endpoint (outcome: why it counts toward a
  // block, none = ok); returns why the direct family got blocked for the host
  report(endpoint: Http2Endpoint, host: string, outcome?: DirectBlockOutcome) {
    const { route } = endpoint;
    if (route === "proxy") return;

    const blocked = this.blockList.record(route, host, outcome === "blocked");
    const throttled = this.throttleList.record(route, host, outcome === "throttled");
    if (!blocked && !throttled) return;

    endpoint.closeIdle(host);
    return blocked ? "blocked" : "throttled";
  }

  retain(urls: string[]) {
    const kept = new Set(urls);

    this.endpoints.forEach((endpoint, url) => {
      if (kept.has(url)) return;

      endpoint.destroy();
      this.endpoints.delete(url);
    });
  }

  countConnections() {
    return _.sumBy([...this.endpoints.values(), ...this.directs.values()], (endpoint) =>
      endpoint.countSessions()
    );
  }

  private isBlocked(route: Route, host: string) {
    return this.blockList.isBlocked(route, host) || this.throttleList.isBlocked(route, host);
  }

  private getDirectKey(family: 4 | 6) {
    return `direct${family}` as const;
  }
}
