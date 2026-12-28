import type { SiteScraperI } from "@/shared/common/interfaces/SiteScraperI";
import { AmazonPlpCrawl } from "@/sites/amazon/plp/AmazonPlpCrawl";
import { AmazonPlpPageScraper } from "@/sites/amazon/plp/AmazonPlpPageScraper";
import type { AmazonAdCategoryDto } from "@/sites/amazon/plp/dtos/AmazonAdCategoryDtos";
import { ApiService } from "@/shared/backend/ApiService";
import { sleep } from "@/shared/common/helpers/sleep";

const CATEGORY_RETRY_DELAY_MS = 60 * 1000;

export class AmazonPlpScraper implements SiteScraperI {
  readonly site = "amazon";
  private apiService: ApiService;
  private pageScraper: AmazonPlpPageScraper;

  constructor(apiService = ApiService.getInstance(), pageScraper = new AmazonPlpPageScraper()) {
    this.apiService = apiService;
    this.pageScraper = pageScraper;
  }

  async execute() {
    while (true) {
      await this.scrape();
    }
  }

  async scrape() {
    try {
      const category = await this.apiService.send<AmazonAdCategoryDto>(
        "amazon/ads/categories/claim"
      );
      await this.pageScraper.execute(new AmazonPlpCrawl(category.name));
    } catch {
      await sleep(CATEGORY_RETRY_DELAY_MS);
    }
  }
}
