import { CronJob } from "cron";
import type net from "node:net";
import type { Http2Endpoint } from "@/shared/http/proxy/Http2Endpoint";
import { Http2SessionPool } from "@/shared/http/proxy/Http2SessionPool";
import { ProxyList } from "@/shared/http/proxy/ProxyList";
import { ProxyPlans } from "@/shared/http/proxy/ProxyPlans";
import { ProxyRouteSelector } from "@/shared/http/proxy/ProxyRouteSelector";
import { ProxyTrafficMeter } from "@/shared/http/proxy/ProxyTrafficMeter";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { tcpPing } from "@/shared/common/helpers/tcp-ping";
import type { DirectBlockOutcome, Route } from "@/shared/http/shared/types/http.types";

// IPv6 address of one.one.one.one, reachable only when the server has IPv6
const IPV6_PING_HOST = "2606:4700:4700::1111";

export class ProxyService {
  private static instance: ProxyService;
  private urls = new Set<string>();
  private loading?: Promise<void>;
  private meter: ProxyTrafficMeter;
  private pool: Http2SessionPool;
  private list: ProxyList;
  private pingIpv6: () => ReturnType<typeof tcpPing>;
  private routes: ProxyRouteSelector;
  private plans: ProxyPlans;

  private constructor(
    meter = new ProxyTrafficMeter(),
    pool = new Http2SessionPool((socket, host, route) =>
      meter.track(socket, host, route)
    ),
    list = new ProxyList(),
    pingIpv6 = () => tcpPing(IPV6_PING_HOST, 443, 2000),
    routes = new ProxyRouteSelector(pool),
    metricsService = MetricsService.getInstance(),
    plans = new ProxyPlans()
  ) {
    this.meter = meter;
    this.pool = pool;
    this.list = list;
    this.pingIpv6 = pingIpv6;
    this.routes = routes;
    this.plans = plans;
    metricsService.gauge("open_connections", () => pool.countConnections());
  }

  public static getInstance(): ProxyService {
    if (!ProxyService.instance) {
      ProxyService.instance = new ProxyService();
    }

    return ProxyService.instance;
  }

  // Direct endpoint when the route selector gives one, else the proxy freed last
  // for the host, else a random one of a plan picked by weight
  getEndpoint(host: string, proxyType = "datacenter") {
    const direct = this.routes.getDirect(host, proxyType);
    if (direct) return direct;

    const url =
      this.pool.takeLastFree(host, (url) => this.urls.has(url)) ?? this.plans.pick();

    return this.pool.get(url);
  }

  // Random proxy for a client of its own; undefined = direct, NO_DIRECT (integration and e2e tests) keeps the proxy
  getProxyUrl(direct = false) {
    if (direct && !process.env.NO_DIRECT) return;

    return this.plans.pick();
  }

  report(endpoint: Http2Endpoint, host: string, outcome?: DirectBlockOutcome) {
    return this.pool.report(endpoint, host, outcome);
  }

  setCountry(host: string, country: string) {
    this.meter.setCountry(host, country);
  }

  track(socket: net.Socket, host: string, route: Route) {
    this.meter.track(socket, host, route);
  }

  collectTraffic() {
    return this.meter.collect();
  }

  start() {
    new CronJob("0 0 */1 * * *", () => this.load()).start();
  }

  load() {
    this.loading ??= Promise.all([this.list.load(), this.pingIpv6()])
      .then(([plans, ipv6]) => {
        this.plans.set(plans);
        this.urls = new Set(this.plans.urls);
        this.pool.retain([...this.urls]);
        this.routes.directFamilies = ipv6 === undefined ? [4] : [4, 6];
        console.log(
          `Proxies: datacenter ${this.urls.size} (${this.plans.describe()}), ` +
            `direct IPv${this.routes.directFamilies.join("+IPv")}`
        );
      })
      .finally(() => {
        this.loading = undefined;
      });

    return this.loading;
  }
}
