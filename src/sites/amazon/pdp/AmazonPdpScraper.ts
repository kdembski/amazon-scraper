import type { SiteScraperI } from "@/shared/common/interfaces/SiteScraperI";
import { AmazonPdpAdScraper } from "@/sites/amazon/pdp/AmazonPdpAdScraper";
import { AmazonCountryService } from "@/sites/amazon/pdp/AmazonCountryService";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { sleep } from "@/shared/common/helpers/sleep";
import { Shutdown } from "@/shared/common/utils/Shutdown";

const POLL_INTERVAL_MS = 1000;
const QUEUE_SECONDS = 5;
const MIN_LOAD_SHARE = 4;

export class AmazonPdpScraper implements SiteScraperI {
  private apiService: ApiService;
  private queueService: TokenBucketQueue;
  private adScraper: AmazonPdpAdScraper;
  private countryService: AmazonCountryService;
  private configService: ScraperConfigService;
  private metricsService: MetricsService;
  private shutdown: Shutdown;

  constructor(
    apiService = ApiService.getInstance(),
    queueService = TokenBucketQueue.getInstance(),
    adScraper = new AmazonPdpAdScraper(),
    countryService = AmazonCountryService.getInstance(),
    configService = ScraperConfigService.getInstance(),
    metricsService = MetricsService.getInstance(),
    shutdown = Shutdown.getInstance()
  ) {
    this.apiService = apiService;
    this.queueService = queueService;
    this.adScraper = adScraper;
    this.countryService = countryService;
    this.configService = configService;
    this.metricsService = metricsService;
    this.shutdown = shutdown;
  }

  async execute() {
    this.countryService.start();

    while (!this.shutdown.isStarted) {
      await this.scrape();
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async scrape() {
    const { batchSize, rps, concurrency } = this.configService.get();
    const lowWater = rps ? rps * QUEUE_SECONDS : concurrency * 2;
    if (this.queueService.length >= lowWater) return;

    const missing = batchSize - this.adScraper.inFlight;
    if (missing < Math.max(batchSize / MIN_LOAD_SHARE, 1)) return;

    try {
      const countries = await this.countryService.get();
      const ads = await this.apiService.send<AmazonAdDto[]>(
        `amazon/ads/claim?batchSize=${missing}`
      );
      this.metricsService.increment("batch_load", { outcome: ads.length ? "ok" : "empty" });
      ads.forEach((ad) => this.adScraper.execute(ad, countries));
    } catch (e: any) {
      this.metricsService.increment("batch_load", { outcome: "failed" });
      console.error("pdp: batch load failed", e?.message);
    }
  }
}
