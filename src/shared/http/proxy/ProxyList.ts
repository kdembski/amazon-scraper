import axios from "axios";
import _ from "lodash";
import { retryForever } from "@/shared/utils/retryForever";
import type { ProxyPlan } from "@/shared/http/http.types";

type WebsharePlan = {
  id: number;
  status: string;
  proxy_subtype: string;
  bandwidth_limit: number;
};

type WebsharePeriod = {
  start_date: string;
  end_date: string;
};

const MIN_TIME_LEFT_MS = 60 * 60 * 1000;
const WEBSHARE_URL = "https://proxy.webshare.io/api/v2";

export class ProxyList {
  load(): Promise<ProxyPlan[]> {
    return retryForever(() => this.downloadPlans(), "proxies: load failed");
  }

  private async downloadPlans(): Promise<ProxyPlan[]> {
    // PROXY_LIST_URL points the list at another source (used by e2e tests)
    if (process.env.PROXY_LIST_URL) {
      return [{ urls: await this.downloadList(process.env.PROXY_LIST_URL), weight: 1 }];
    }
    return this.downloadWebsharePlans();
  }

  private async downloadWebsharePlans() {
    const plans: ProxyPlan[] = [];
    for (const key of this.getApiKeys()) {
      const token = await this.getListToken(key);
      const period = await this.getPeriod(key);
      for (const plan of await this.getDatacenterPlans(key)) {
        const urls = await this.downloadList(this.getPlanListUrl(token, plan));
        const used = await this.getUsedBandwidth(key, plan, period).catch(() => 0);
        plans.push({ urls, weight: this.getWeight(plan, period, used) });
      }
    }
    return plans;
  }

  private getApiKeys() {
    return _.compact([process.env.PROXY_API_KEY, process.env.PROXY_API_KEY2]);
  }

  private getAuth(key: string) {
    return { headers: { Authorization: `Token ${key}` } };
  }

  private async getListToken(key: string) {
    const response = await axios.get<{ proxy_list_download_token: string }>(
      `${WEBSHARE_URL}/proxy/config/`,
      this.getAuth(key)
    );
    return response.data.proxy_list_download_token;
  }

  private async getPeriod(key: string) {
    const response = await axios.get<WebsharePeriod>(
      `${WEBSHARE_URL}/subscription/`,
      this.getAuth(key)
    );
    return response.data;
  }

  private async getDatacenterPlans(key: string) {
    const response = await axios.get<{ results: WebsharePlan[] }>(
      `${WEBSHARE_URL}/subscription/plan/`,
      this.getAuth(key)
    );
    return response.data.results.filter(
      (plan) => plan.status === "active" && plan.proxy_subtype === "default"
    );
  }

  private async getUsedBandwidth(key: string, plan: WebsharePlan, period: WebsharePeriod) {
    const response = await axios.get<{ bandwidth_total: number }>(
      `${WEBSHARE_URL}/stats/aggregate/`,
      {
        ...this.getAuth(key),
        params: {
          plan_id: plan.id,
          timestamp__gte: period.start_date,
          timestamp__lte: period.end_date,
        },
      }
    );
    return response.data.bandwidth_total;
  }

  private getWeight(plan: WebsharePlan, period: WebsharePeriod, used: number) {
    const left = Math.max(0, plan.bandwidth_limit * 1e9 - used);
    const timeLeft = Date.parse(period.end_date) - Date.now();

    return left / Math.max(MIN_TIME_LEFT_MS, timeLeft);
  }

  private getPlanListUrl(token: string, plan: WebsharePlan) {
    return `${WEBSHARE_URL}/proxy/list/download/${token}/-/any/username/direct/-/?plan_id=${plan.id}`;
  }

  private async downloadList(url: string) {
    const { data } = await axios.get<string>(url);
    return data
      .split(/\r?\n/)
      .filter((line) => !!line)
      .map((line) => this.toUrl(line));
  }

  private toUrl(line: string) {
    const [host, port, username, password] = line.split(":");
    return `http://${username}:${password}@${host}:${port}`;
  }
}
