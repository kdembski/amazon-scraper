import { CronJob } from "cron";
import { ProxyList } from "@/shared/http/proxy/ProxyList";
import { ProxyPlans } from "@/shared/http/proxy/ProxyPlans";

export class OnDemandProxyPool {
  private static instance: OnDemandProxyPool;

  private constructor(
    private list = new ProxyList(),
    random = Math.random,
    private plans = new ProxyPlans(random)
  ) {}

  public static getInstance(): OnDemandProxyPool {
    if (!OnDemandProxyPool.instance) {
      OnDemandProxyPool.instance = new OnDemandProxyPool();
    }

    return OnDemandProxyPool.instance;
  }

  async load() {
    this.plans.set(await this.list.load());
  }

  start() {
    new CronJob("0 0 */1 * * *", () => this.load()).start();
  }

  pick() {
    return this.plans.pick();
  }

  // undefined = direct; NO_DIRECT (integration and e2e tests) keeps the proxy
  getUrl(direct = false) {
    if (direct && !process.env.NO_DIRECT) return;

    return this.pick();
  }
}
