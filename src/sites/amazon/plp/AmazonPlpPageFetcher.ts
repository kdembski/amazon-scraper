import type { Document } from "domhandler";
import { AmazonPageReader } from "@/sites/amazon/shared/AmazonPageReader";
import { AmazonService } from "@/sites/amazon/shared/AmazonService";
import type { AmazonPlpAdDto } from "@/sites/amazon/plp/dtos/AmazonPlpAdDtos";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { RetryBackoff } from "@/shared/common/utils/RetryBackoff";
import { sleep } from "@/shared/common/helpers/sleep";

type PlpBuildResult = { isValid: boolean; ads: AmazonPlpAdDto[] };

type PageRequest<T> = {
  url: string;
  referer: string;
  build: (document: Document) => T;
  stopAt?: string[];
};

type PageResult<T> = { page?: T; failed: number };

const BATCH_FULL_DELAY_MS = 1000;

export const PLP_MAX_FAILED_ATTEMPTS = 10;

const PLP_PROXY_TYPE = "mixed1/2";

export class AmazonPlpPageFetcher {
  inFlight = 0;
  private amazonService: AmazonService;
  private configService: ScraperConfigService;
  private pageReader: AmazonPageReader;

  constructor(
    amazonService = AmazonService.getInstance(),
    configService = ScraperConfigService.getInstance(),
    metricsService = MetricsService.getInstance(),
    pageReader = new AmazonPageReader("plp", "invalid", metricsService)
  ) {
    this.amazonService = amazonService;
    this.configService = configService;
    this.pageReader = pageReader;
  }

  async fetch<T extends PlpBuildResult>(request: PageRequest<T>): Promise<PageResult<T>> {
    while (this.inFlight >= this.configService.get().batchSize) {
      await sleep(BATCH_FULL_DELAY_MS);
    }

    this.inFlight++;
    try {
      return await this.fetchPage(request);
    } finally {
      this.inFlight--;
    }
  }

  private async fetchPage<T extends PlpBuildResult>(request: PageRequest<T>): Promise<PageResult<T>> {
    const retry = new RetryBackoff(PLP_MAX_FAILED_ATTEMPTS);

    while (!retry.isExhausted) {
      const html = await this.get(request);
      const page =
        html !== undefined &&
        this.pageReader.read(html, {
          country: "pl",
          build: request.build,
          hasData: (result) => result.ads.length > 0,
        });
      if (page) return { page, failed: retry.failed };

      retry.fail();
      if (!retry.isExhausted) await retry.wait();
    }

    return { failed: retry.failed };
  }

  private get({ url, referer, stopAt }: Omit<PageRequest<unknown>, "build">) {
    return this.amazonService
      .get(url, referer, { stopAt, proxyType: PLP_PROXY_TYPE })
      .catch(() => undefined);
  }
}
