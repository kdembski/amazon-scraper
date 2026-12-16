import { CronJob } from "cron";
import _ from "lodash";
import { codedError } from "@/shared/http/abort";
import { ProxyList } from "@/shared/http/proxy/ProxyList";
import type { ProxyPlan } from "@/shared/http/http.types";

export class OnDemandProxyPool {
  private static instance: OnDemandProxyPool;
  private plans: ProxyPlan[] = [];
  private totalWeight = 0;

  private constructor(
    private list = new ProxyList(),
    private random = Math.random
  ) {}

  public static getInstance(): OnDemandProxyPool {
    if (!OnDemandProxyPool.instance) {
      OnDemandProxyPool.instance = new OnDemandProxyPool();
    }

    return OnDemandProxyPool.instance;
  }

  async load() {
    const plans = await this.list.load();
    this.plans = plans.filter((plan) => plan.urls.length);
    this.totalWeight = _.sumBy(this.plans, "weight");
  }

  start() {
    new CronJob("0 0 */1 * * *", () => this.load()).start();
  }

  pick() {
    const { urls } = this.pickPlan();
    if (!urls.length) throw codedError("No proxies loaded", "ERR_NO_PROXY");

    return urls[Math.floor(this.random() * urls.length)];
  }

  // undefined = direct; NO_DIRECT (integration and e2e tests) keeps the proxy
  getUrl(direct = false) {
    if (direct && !process.env.NO_DIRECT) return;

    return this.pick();
  }

  private pickPlan() {
    let left = this.random() * this.totalWeight;
    const plan = this.plans.find((plan) => (left -= plan.weight) < 0);
    if (plan) return plan;

    return this.plans[Math.floor(this.random() * this.plans.length)] ?? { urls: [] };
  }
}
