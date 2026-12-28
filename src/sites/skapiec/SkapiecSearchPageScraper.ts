import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";
import { toSearchQuery } from "@/sites/shared/helpers/to-search-query";
import { ComparisonSearchPageScraper } from "@/sites/shared/ComparisonSearchPageScraper";
import { ShopOfferParser } from "@/sites/shared/ShopOfferParser";
import { SkapiecSearchParser } from "@/sites/skapiec/SkapiecSearchParser";

const BASE_URL = "https://www.skapiec.pl/";

export class SkapiecSearchPageScraper extends ComparisonSearchPageScraper {
  private parser: SkapiecSearchParser;

  constructor(
    parser = new SkapiecSearchParser(),
    reporter = new OnDemandPageReporter(),
    offerParser = new ShopOfferParser({
      offer: ".product-offer",
      shop: ".product-offer__logo_and_rating__logo",
      price: ".product-offer__pricing-and-cta__price",
    })
  ) {
    super(BASE_URL, offerParser, reporter);
    this.parser = parser;
  }

  async search(query: string, client: OnDemandClient) {
    const html = await this.getPage(`${BASE_URL}szukaj?query=${toSearchQuery(query)}`, client);
    if (!this.parser.isResultsPage(html)) return this.reporter.fail("blocked");

    return this.reporter.countProducts(this.parser.getProducts(html));
  }
}
