import type { SiteScraper } from "@/shared/interfaces/SiteScraper";
import { AmazonPlpCrawl } from "@/sites/amazon/plp/AmazonPlpCrawl";
import { AmazonPlpPageScraper } from "@/sites/amazon/plp/AmazonPlpPageScraper";
import type { AmazonAdCategory } from "@/sites/amazon/amazon.types";
import { ApiService } from "@/shared/backend/ApiService";
import { sleep } from "@/shared/utils/sleep";

const CATEGORY_RETRY_DELAY_MS = 60 * 1000;

export class AmazonPlpScraper implements SiteScraper {
  readonly site = "amazon";

  constructor(
    private apiService = ApiService.getInstance(),
    private pageScraper = new AmazonPlpPageScraper()
  ) {}

  async execute() {
    while (true) {
      await this.scrape();
    }
  }

  async scrape() {
    try {
      const category = await this.apiService.get<AmazonAdCategory>(
        "amazon/ads/categories/scrap"
      );
      await this.pageScraper.execute(new AmazonPlpCrawl(category.name));
    } catch {
      await sleep(CATEGORY_RETRY_DELAY_MS);
    }
  }
}
