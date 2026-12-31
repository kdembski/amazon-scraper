import { RetryBackoff } from "@/shared/common/utils/RetryBackoff";
import { timedOut } from "@/shared/http/shared/helpers/abort";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { OnDemandResultSender } from "@/shared/on-demand/OnDemandResultSender";
import { toOnDemandErrorCode } from "@/shared/on-demand/helpers/to-on-demand-error-code";
import type { OnDemandRequestDto } from "@/shared/on-demand/dtos/OnDemandDtos";

export const ON_DEMAND_SEND_MARGIN_MS = 1000;
export const ON_DEMAND_MAX_ATTEMPTS = 6;
// Keeps the waits of 6 attempts within 15 s of the backend's 30 s timeout
const MAX_RETRY_DELAY_MS = 4 * 1000;

// One on-demand request: attempts on new proxies (or direct) with a backoff until one succeeds, within the deadline
export class OnDemandRequestScraper {
  inFlight = 0;
  private runner: OnDemandRunnerI;
  private resultSender: OnDemandResultSender;
  private proxyService: ProxyService;
  private metricsService: MetricsService;
  private createClient: (proxyUrl: string | undefined, signal: AbortSignal) => OnDemandClient;

  constructor(
    runner: OnDemandRunnerI,
    resultSender: OnDemandResultSender,
    proxyService = ProxyService.getInstance(),
    metricsService = MetricsService.getInstance(),
    createClient = (proxyUrl: string | undefined, signal: AbortSignal) => new OnDemandClient(proxyUrl, signal)
  ) {
    this.runner = runner;
    this.resultSender = resultSender;
    this.proxyService = proxyService;
    this.metricsService = metricsService;
    this.createClient = createClient;
    metricsService.gauge("on_demand_in_flight", () => this.inFlight);
  }

  async execute({ id, input, timeoutMs }: OnDemandRequestDto) {
    this.inFlight++;
    const startedAt = Date.now();
    const deadline = new AbortController();

    try {
      const output = await this.withDeadline(this.attempt(input, deadline.signal), deadline, timeoutMs);
      this.inFlight--;
      this.count("ok", startedAt);
      this.resultSender.ok(id, output);
    } catch (e) {
      this.inFlight--;
      this.count("failed", startedAt);
      this.resultSender.failed(id, toOnDemandErrorCode(e));
    }
  }

  private async attempt(input: unknown, signal: AbortSignal) {
    const retry = new RetryBackoff(this.runner.maxAttempts ?? ON_DEMAND_MAX_ATTEMPTS, MAX_RETRY_DELAY_MS);

    while (true) {
      try {
        return await this.runner.execute(input, this.createClient(this.proxyService.getProxyUrl(this.runner.direct), signal));
      } catch (e) {
        retry.fail();
        if (retry.isExhausted || signal.aborted || toOnDemandErrorCode(e) === "parse_error") throw e;

        await retry.wait();
        if (signal.aborted) throw e;
      }
    }
  }

  private withDeadline<T>(promise: Promise<T>, deadline: AbortController, timeoutMs?: number) {
    if (timeoutMs === undefined) return promise;

    let timer!: ReturnType<typeof setTimeout>;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(timedOut("On-demand deadline"));
        deadline.abort();
      }, timeoutMs - ON_DEMAND_SEND_MARGIN_MS);
    });

    return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
  }

  private count(outcome: "ok" | "failed", startedAt: number) {
    this.metricsService.increment("on_demand", { outcome });
    this.metricsService.increment("on_demand_ms", {}, Date.now() - startedAt);
  }
}
