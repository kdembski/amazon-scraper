import { timedOut } from "@/shared/http/shared/helpers/abort";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import type { OnDemandResultSender } from "@/shared/on-demand/OnDemandResultSender";
import { toOnDemandErrorCode } from "@/shared/on-demand/helpers/to-on-demand-error-code";
import type { OnDemandRequestDto } from "@/shared/on-demand/dtos/OnDemandDtos";

export const ON_DEMAND_SEND_MARGIN_MS = 1000;
export const ON_DEMAND_MAX_ATTEMPTS = 6;

type Deadline = { passed: boolean };

// One on-demand request: attempts on new proxies (or direct) until one succeeds, within the deadline
export class OnDemandRequestScraper {
  inFlight = 0;
  private runner: OnDemandRunnerI;
  private resultSender: OnDemandResultSender;
  private pool: OnDemandProxyPool;
  private metricsService: MetricsService;
  private createClient: (proxyUrl?: string) => OnDemandClient;

  constructor(
    runner: OnDemandRunnerI,
    resultSender: OnDemandResultSender,
    pool = OnDemandProxyPool.getInstance(),
    metricsService = MetricsService.getInstance(),
    createClient = (proxyUrl?: string) => new OnDemandClient(proxyUrl)
  ) {
    this.runner = runner;
    this.resultSender = resultSender;
    this.pool = pool;
    this.metricsService = metricsService;
    this.createClient = createClient;
    metricsService.gauge("on_demand_in_flight", () => this.inFlight);
  }

  async execute({ id, input, timeoutMs }: OnDemandRequestDto) {
    this.inFlight++;
    const startedAt = Date.now();
    const deadline: Deadline = { passed: false };

    try {
      const output = await this.withDeadline(this.attempt(input, deadline), deadline, timeoutMs);
      this.inFlight--;
      this.count("ok", startedAt);
      this.resultSender.ok(id, output);
    } catch (e) {
      this.inFlight--;
      this.count("failed", startedAt);
      this.resultSender.failed(id, toOnDemandErrorCode(e));
    }
  }

  private async attempt(input: unknown, deadline: Deadline) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.runner.execute(input, this.createClient(this.pool.getUrl(this.runner.direct)));
      } catch (e) {
        const isLast = attempt === (this.runner.maxAttempts ?? ON_DEMAND_MAX_ATTEMPTS) || deadline.passed;
        if (isLast || toOnDemandErrorCode(e) === "parse_error") throw e;
      }
    }
  }

  private withDeadline<T>(promise: Promise<T>, deadline: Deadline, timeoutMs?: number) {
    if (timeoutMs === undefined) return promise;

    let timer!: ReturnType<typeof setTimeout>;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        deadline.passed = true;
        reject(timedOut("On-demand deadline"));
      }, timeoutMs - ON_DEMAND_SEND_MARGIN_MS);
    });

    return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
  }

  private count(outcome: "ok" | "failed", startedAt: number) {
    this.metricsService.increment("on_demand", { outcome });
    this.metricsService.increment("on_demand_ms", {}, Date.now() - startedAt);
  }
}
