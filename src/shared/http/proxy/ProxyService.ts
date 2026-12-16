import { CronJob } from "cron";
import _ from "lodash";
import type net from "node:net";
import { codedError } from "@/shared/http/abort";
import type { Http2Endpoint } from "@/shared/http/proxy/Http2Endpoint";
import { Http2SessionPool } from "@/shared/http/proxy/Http2SessionPool";
import { ProxyList } from "@/shared/http/proxy/ProxyList";
import { ProxyRouteSelector } from "@/shared/http/proxy/ProxyRouteSelector";
import { ProxyTrafficMeter } from "@/shared/http/proxy/ProxyTrafficMeter";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { tcpPing } from "@/shared/utils/tcpPing";
import type { ProxyPlan, Route } from "@/shared/http/http.types";
import type { DirectBlockOutcome } from "@/shared/metrics/metrics.types";

// IPv6 address of one.one.one.one, reachable only when the server has IPv6
const IPV6_PING_HOST = "2606:4700:4700::1111";

export class ProxyService {
  private static instance: ProxyService;
  private plans: ProxyPlan[] = [];
  private urls = new Set<string>();
  private totalWeight = 0;
  private loading?: Promise<void>;

  private constructor(
    private meter = new ProxyTrafficMeter(),
    private pool = new Http2SessionPool((socket, host, route) =>
      meter.track(socket, host, route)
    ),
    private list = new ProxyList(),
    private pingIpv6 = () => tcpPing(IPV6_PING_HOST, 443, 2000),
    private routes = new ProxyRouteSelector(pool),
    metricsService = MetricsService.getInstance()
  ) {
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
      this.pool.takeLastFree(host, (url) => this.urls.has(url)) ?? this.getRandomProxy();

    return this.pool.get(url);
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

  private getRandomProxy() {
    const { urls } = this.pickPlan();
    if (!urls.length) throw codedError("No proxies loaded", "ERR_NO_PROXY");

    return urls[Math.floor(Math.random() * urls.length)];
  }

  // Plan with a chance proportional to its weight; any plan when all are 0
  private pickPlan() {
    let left = Math.random() * this.totalWeight;
    const plan = this.plans.find((plan) => (left -= plan.weight) < 0);
    if (plan) return plan;

    return this.plans[Math.floor(Math.random() * this.plans.length)] ?? { urls: [] };
  }

  collectTraffic() {
    return this.meter.collect();
  }

  start() {
    new CronJob("0 0 */1 * * *", () => this.loadProxies()).start();
  }

  loadProxies() {
    this.loading ??= Promise.all([this.list.load(), this.pingIpv6()])
      .then(([plans, ipv6]) => {
        this.plans = plans.filter((plan) => plan.urls.length);
        this.urls = new Set(this.plans.flatMap((plan) => plan.urls));
        this.totalWeight = _.sumBy(this.plans, "weight");
        this.pool.retain([...this.urls]);
        this.routes.directFamilies = ipv6 === undefined ? [4] : [4, 6];
        console.log(
          `Proxies: datacenter ${this.urls.size} (${this.describePlans()}), ` +
            `direct IPv${this.routes.directFamilies.join("+IPv")}`
        );
      })
      .finally(() => {
        this.loading = undefined;
      });

    return this.loading;
  }

  private describePlans() {
    return this.plans
      .map((plan) => {
        const share = this.totalWeight ? plan.weight / this.totalWeight : 0;
        return `${plan.urls.length} ${Math.round(share * 100)}%`;
      })
      .join(", ");
  }
}
