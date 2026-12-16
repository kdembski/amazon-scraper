import type { Document } from "domhandler";
import { AmazonPageReader } from "@/sites/amazon/AmazonPageReader";
import { AmazonService } from "@/sites/amazon/AmazonService";
import { AmazonPlpAd } from "@/sites/amazon/types/amazon.types";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { RetryBackoff } from "@/shared/utils/RetryBackoff";
import { sleep } from "@/shared/utils/sleep";

type PlpBuildResult = { isValid: boolean; ads: AmazonPlpAd[] };

const BATCH_FULL_DELAY = 1000;

export const PLP_MAX_FAILED_ATTEMPTS = 10;

const PLP_PROXY_TYPE = "mixed1/2";

export class AmazonPlpPageFetcher {
  inFlight = 0;

  constructor(
    private amazonService = AmazonService.getInstance(),
    private configService = ScraperConfigService.getInstance(),
    private metricsService = MetricsService.getInstance(),
    private pageReader = new AmazonPageReader("plp", "invalid", metricsService)
  ) {}

  async fetch<T extends PlpBuildResult>(
    url: string,
    referer: string,
    build: (document: Document) => T,
    stopAt?: string[]
  ): Promise<{ page?: T; failed: number }> {
    while (this.inFlight >= this.configService.get().batchSize) {
      await sleep(BATCH_FULL_DELAY);
    }

    this.inFlight++;
    try {
      return await this.fetchPage(url, referer, build, stopAt);
    } finally {
      this.inFlight--;
    }
  }

  private async fetchPage<T extends PlpBuildResult>(
    url: string,
    referer: string,
    build: (document: Document) => T,
    stopAt?: string[]
  ): Promise<{ page?: T; failed: number }> {
    const retry = new RetryBackoff(PLP_MAX_FAILED_ATTEMPTS);

    while (!retry.isExhausted) {
      const html = await this.get(url, referer, stopAt);
      const page =
        html !== undefined &&
        this.pageReader.read(html, {
          country: "pl",
          build,
          hasData: (result) => result.ads.length > 0,
        });
      if (page) return { page, failed: retry.failed };

      retry.fail();
      if (!retry.isExhausted) await retry.wait();
    }

    return { failed: retry.failed };
  }

  private get(url: string, referer: string, stopAt?: string[]) {
    return this.amazonService
      .get<string>(url, referer, { stopAt, proxyType: PLP_PROXY_TYPE })
      .catch(() => undefined);
  }
}
