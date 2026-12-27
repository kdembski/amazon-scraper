import { CronJob } from "cron";
import { ScraperNameResolver } from "@/shared/args/ScraperNameResolver";
import { ApiService } from "@/shared/backend/ApiService";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { retryForever } from "@/shared/common/helpers/retry-forever";

type ScraperConfig = {
  concurrency: number;
  rps: number;
  batchSize: number;
};

const MIN_VALUES: ScraperConfig = { concurrency: 1, rps: 0, batchSize: 1 };

export class ScraperConfigService {
  private static instance: ScraperConfigService;
  private config: ScraperConfig = { concurrency: 10, rps: 0, batchSize: 50 };
  private apiService: ApiService;
  private queue: TokenBucketQueue;
  private nameResolver: ScraperNameResolver;

  private constructor(
    apiService = ApiService.getInstance(),
    queue = TokenBucketQueue.getInstance(),
    nameResolver = ScraperNameResolver.getInstance()
  ) {
    this.apiService = apiService;
    this.queue = queue;
    this.nameResolver = nameResolver;
  }

  public static getInstance(): ScraperConfigService {
    if (!ScraperConfigService.instance) {
      ScraperConfigService.instance = new ScraperConfigService();
    }

    return ScraperConfigService.instance;
  }

  get() {
    return this.config;
  }

  load() {
    return retryForever(async () => this.apply(await this.fetch()), "config: load failed");
  }

  start() {
    new CronJob("0 * * * * *", () => this.refresh()).start();
  }

  async refresh() {
    try {
      this.apply(await this.fetch());
    } catch (e: any) {
      console.error("config: refresh failed", e?.message);
    }
  }

  private async fetch() {
    return this.apiService.get<ScraperConfig>(
      `scrapers/${await this.nameResolver.get()}/config`,
      { timeout: 10 * 1000 }
    );
  }

  private apply(next: ScraperConfig) {
    const keys = Object.keys(MIN_VALUES) as (keyof ScraperConfig)[];
    const config = { ...this.config };

    keys.forEach((key) => {
      const value = next[key];
      if (!Number.isInteger(value) || value < MIN_VALUES[key]) {
        console.warn(`config: invalid ${key} ${value}`);
        return;
      }
      if (value === config[key]) return;

      console.log(`config: ${key} ${config[key]} -> ${value}`);
      config[key] = value;
    });

    this.queue.concurrency = config.concurrency;
    if (config.rps !== this.queue.rps) this.queue.setRps(config.rps);
    this.config = config;
  }
}
