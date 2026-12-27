import _ from "lodash";
import { codedError } from "@/shared/http/shared/helpers/abort";
import type { ProxyPlan } from "@/shared/http/shared/types/http.types";

// Loaded proxy plans, a plan picked with a chance proportional to its weight
export class ProxyPlans {
  private plans: ProxyPlan[] = [];
  private totalWeight = 0;
  private random: () => number;

  constructor(random = () => Math.random()) {
    this.random = random;
  }

  get urls() {
    return this.plans.flatMap((plan) => plan.urls);
  }

  set(plans: ProxyPlan[]) {
    this.plans = plans.filter((plan) => plan.urls.length);
    this.totalWeight = _.sumBy(this.plans, "weight");
  }

  // Random proxy of the picked plan
  pick() {
    const { urls } = this.pickPlan();
    if (!urls.length) throw codedError("No proxies loaded", "ERR_NO_PROXY");

    return urls[Math.floor(this.random() * urls.length)];
  }

  describe() {
    return this.plans
      .map((plan) => {
        const share = this.totalWeight ? plan.weight / this.totalWeight : 0;
        return `${plan.urls.length} ${Math.round(share * 100)}%`;
      })
      .join(", ");
  }

  // Any plan when all weights are 0
  private pickPlan() {
    let left = this.random() * this.totalWeight;
    const plan = this.plans.find((plan) => (left -= plan.weight) < 0);
    if (plan) return plan;

    return this.plans[Math.floor(this.random() * this.plans.length)] ?? { urls: [] };
  }
}
