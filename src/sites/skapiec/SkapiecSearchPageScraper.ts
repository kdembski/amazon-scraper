import { HttpStatusError } from "@/shared/http/HttpStatusError";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome } from "@/shared/metrics/metrics.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { toSearchQuery } from "@/shared/on-demand/toSearchQuery";
import { pickOffer } from "@/sites/pickOffer";
import { ShopOfferParser } from "@/sites/ShopOfferParser";
import { SkapiecSearchParser } from "@/sites/skapiec/SkapiecSearchParser";

const BASE_URL = "https://www.skapiec.pl/";

export class SkapiecSearchPageScraper implements SearchPageScraper {
  constructor(
    private parser = new SkapiecSearchParser(),
    private metricsService = MetricsService.getInstance(),
    private offerParser = new ShopOfferParser({
      offer: ".product-offer",
      shop: ".product-offer__logo_and_rating__logo",
      price: ".product-offer__pricing-and-cta__price",
      link: "a.product-offer__link",
    })
  ) {}

  async search(query: string, client: OnDemandClient) {
    const html = await this.getPage(`${BASE_URL}szukaj?query=${toSearchQuery(query)}`, client);
    if (!this.parser.isResultsPage(html)) return this.fail();

    const products = this.parser.getProducts(html);
    this.count(products.length ? "data" : "no_data");
    return products;
  }

  async getOffer(url: string, client: OnDemandClient) {
    const offers = this.offerParser.getOffers(await this.getPage(url, client), url);
    if (!offers.length) return this.fail();

    this.count("data");
    return pickOffer(offers);
  }

  private async getPage(url: string, client: OnDemandClient) {
    const { status, html } = await client.get(url, { referer: BASE_URL });
    if (status >= 400) throw new HttpStatusError(status);

    return html;
  }

  private fail(): never {
    this.count("blocked");
    throw new OnDemandError("blocked");
  }

  private count(outcome: OnDemandResponseOutcome) {
    this.metricsService.increment("responses", { outcome });
  }
}
