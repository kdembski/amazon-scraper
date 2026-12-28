import type { SiteScraperI } from "@/shared/common/interfaces/SiteScraperI";
import { AmazonPlpCrawl } from "@/sites/amazon/plp/AmazonPlpCrawl";
import { AmazonPlpPageScraper } from "@/sites/amazon/plp/AmazonPlpPageScraper";
import type { AmazonAdCategoryDto } from "@/sites/amazon/plp/dtos/AmazonAdCategoryDtos";
import { ApiService } from "@/shared/backend/ApiService";
import { sleep } from "@/shared/common/helpers/sleep";
import { Shutdown } from "@/shared/common/utils/Shutdown";

const CATEGORY_RETRY_DELAY_MS = 60 * 1000;

export class AmazonPlpScraper implements SiteScraperI {
  private apiService: ApiService;
  private pageScraper: AmazonPlpPageScraper;
  private shutdown: Shutdown;

  constructor(
    apiService = ApiService.getInstance(),
    pageScraper = new AmazonPlpPageScraper(),
    shutdown = Shutdown.getInstance()
  ) {
    this.apiService = apiService;
    this.pageScraper = pageScraper;
    this.shutdown = shutdown;
  }

  async execute() {
    while (!this.shutdown.isStarted) {
      await this.scrape();
    }
  }

  async scrape() {
    try {
      const category = await this.apiService.send<AmazonAdCategoryDto>(
        "amazon/ads/categories/claim"
      );
      await this.pageScraper.execute(new AmazonPlpCrawl(category.name));
    } catch (e: any) {
      console.error("plp: category scrape failed", e?.message);
      await sleep(CATEGORY_RETRY_DELAY_MS);
    }
  }
}
