import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { toSearchQuery } from "@/shared/on-demand/helpers/to-search-query";
import { ComparisonSearchPageScraper } from "@/sites/shared/ComparisonSearchPageScraper";
import { ShopOfferParser } from "@/sites/shared/ShopOfferParser";
import { SkapiecSearchParser } from "@/sites/skapiec/SkapiecSearchParser";

const BASE_URL = "https://www.skapiec.pl/";

export class SkapiecSearchPageScraper extends ComparisonSearchPageScraper {
  private parser: SkapiecSearchParser;

  constructor(
    parser = new SkapiecSearchParser(),
    metricsService = MetricsService.getInstance(),
    offerParser = new ShopOfferParser({
      offer: ".product-offer",
      shop: ".product-offer__logo_and_rating__logo",
      price: ".product-offer__pricing-and-cta__price",
    })
  ) {
    super(BASE_URL, offerParser, metricsService);
    this.parser = parser;
  }

  async search(query: string, client: OnDemandClient) {
    const html = await this.getPage(`${BASE_URL}szukaj?query=${toSearchQuery(query)}`, client);
    if (!this.parser.isResultsPage(html)) return this.reporter.fail("blocked");

    return this.reporter.countProducts(this.parser.getProducts(html));
  }
}
