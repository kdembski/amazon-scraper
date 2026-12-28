import { MetricsService } from "@/shared/metrics/MetricsService";
import type { FoundProduct, OnDemandResponseOutcome, UnlockOutcome } from "@/shared/on-demand/types/on-demand.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";

// Counts the pages and unlock attempts of an on-demand site
export class OnDemandPageReporter {
  private metricsService: MetricsService;

  constructor(metricsService = MetricsService.getInstance()) {
    this.metricsService = metricsService;
  }

  countResponse(outcome: OnDemandResponseOutcome) {
    this.metricsService.increment("responses", { outcome });
  }

  countProducts(products: FoundProduct[]) {
    this.countResponse(products.length ? "data" : "no_data");
    return products;
  }

  countUnlock(outcome: UnlockOutcome) {
    this.metricsService.increment("unlocks", { outcome });
  }

  // Counts the response and throws its outcome
  fail(outcome: "blocked" | "captcha" | "turnstile"): never {
    this.countResponse(outcome);
    throw new OnDemandError(outcome);
  }
}
