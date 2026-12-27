import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { toSearchQuery } from "@/shared/on-demand/toSearchQuery";
import { ComparisonSearchPageScraper } from "@/sites/ComparisonSearchPageScraper";
import { ShopOfferParser } from "@/sites/ShopOfferParser";
import { SkapiecSearchParser } from "@/sites/skapiec/SkapiecSearchParser";

const BASE_URL = "https://www.skapiec.pl/";

export class SkapiecSearchPageScraper extends ComparisonSearchPageScraper {
  constructor(
    private parser = new SkapiecSearchParser(),
    metricsService = MetricsService.getInstance(),
    offerParser = new ShopOfferParser({
      offer: ".product-offer",
      shop: ".product-offer__logo_and_rating__logo",
      price: ".product-offer__pricing-and-cta__price",
    })
  ) {
    super(BASE_URL, offerParser, metricsService);
  }

  async search(query: string, client: OnDemandClient) {
    const html = await this.getPage(`${BASE_URL}szukaj?query=${toSearchQuery(query)}`, client);
    if (!this.parser.isResultsPage(html)) return this.fail("blocked");

    const products = this.parser.getProducts(html);
    this.countResponse(products.length ? "data" : "no_data");
    return products;
  }
}
