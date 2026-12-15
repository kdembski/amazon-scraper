import { ApiService } from "@/shared/backend/ApiService";
import { BatchSender } from "@/shared/backend/BatchSender";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { timedOut } from "@/shared/http/abort";
import { SiteScraper } from "@/shared/interfaces/SiteScraper";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import { ProxySession } from "@/shared/on-demand/ProxySession";
import { toOnDemandErrorCode } from "@/shared/on-demand/toOnDemandErrorCode";
import type {
  OnDemandRequest,
  OnDemandResult,
  OnDemandRunner,
} from "@/shared/on-demand/on-demand.types";
import { sleep } from "@/shared/utils/sleep";

export const ON_DEMAND_DEADLINE_MS = 25 * 1000;
export const ON_DEMAND_MAX_ATTEMPTS = 3;
export const ON_DEMAND_POLL_MS = 1000;

// Pulls on-demand requests of one site from the backend and posts their results
export class OnDemandScraper implements SiteScraper {
  private running = 0;

  constructor(
    public site: string,
    private path: string,
    private runner: OnDemandRunner,
    private pool = OnDemandProxyPool.getInstance(),
    private apiService = ApiService.getInstance(),
    private configService = ScraperConfigService.getInstance(),
    private metricsService = MetricsService.getInstance(),
    private sender = new BatchSender<OnDemandResult>(
      `${path}/batch`,
      (results) => ({ results }),
      100,
      200
    ),
    private createSession = (url: string) => new ProxySession(url)
  ) {}

  async execute() {
    await this.pool.load();
    this.pool.start();

    while (true) {
      await this.tick();
      await sleep(ON_DEMAND_POLL_MS);
    }
  }

  async tick() {
    const free = this.configService.get().concurrency - this.running;
    if (free <= 0) return;

    try {
      const requests = await this.apiService.get<OnDemandRequest[]>(
        `${this.path}/scrap?batchSize=${free}`
      );
      requests.forEach((request) => this.serve(request));
    } catch (e: any) {
      console.error(`${this.site}: on-demand poll failed`, e?.message);
    }
  }

  private async serve({ id, input }: OnDemandRequest) {
    this.running++;
    const startedAt = Date.now();

    const deadline = { passed: false };
    const result = await this.withDeadline(this.attempt(input, deadline), deadline).then(
      (output): OnDemandResult => ({ id, status: "ok", output }),
      (e): OnDemandResult => ({ id, status: "failed", error: toOnDemandErrorCode(e) })
    );

    this.running--;
    this.metricsService.increment("on_demand", { outcome: result.status });
    this.metricsService.increment("on_demand_ms", {}, Date.now() - startedAt);
    this.sender.add(result);
  }

  private async attempt(input: unknown, deadline: { passed: boolean }) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.runner(input, this.createSession(this.pool.pick()));
      } catch (e) {
        const isLast = attempt === ON_DEMAND_MAX_ATTEMPTS || deadline.passed;
        if (isLast || toOnDemandErrorCode(e) === "parse_error") throw e;
      }
    }
  }

  private withDeadline<T>(promise: Promise<T>, deadline: { passed: boolean }) {
    let timer!: ReturnType<typeof setTimeout>;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        deadline.passed = true;
        reject(timedOut("On-demand deadline"));
      }, ON_DEMAND_DEADLINE_MS);
    });

    return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
  }
}
