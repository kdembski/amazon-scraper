import { HttpStatusError } from "@/shared/http/HttpStatusError";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome } from "@/shared/metrics/metrics.types";
import type { FoundProduct } from "@/shared/on-demand/on-demand.types";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import { pickOffer } from "@/sites/utils/pickOffer";
import type { ShopOfferParser } from "@/sites/ShopOfferParser";

// Price comparison site; each site's page scraper extends it with its search
export abstract class ComparisonSearchPageScraper implements SearchPageScraper {
  constructor(
    private baseUrl: string,
    private offerParser: ShopOfferParser,
    protected metricsService: MetricsService
  ) {}

  abstract search(query: string, client: OnDemandClient): Promise<FoundProduct[]>;

  async getOffer(url: string, client: OnDemandClient) {
    const offers = this.offerParser.getOffers(await this.getPage(url, client), url);
    if (!offers.length) return this.fail("blocked");

    this.countResponse("data");
    return pickOffer(offers);
  }

  protected async getPage(url: string, client: OnDemandClient) {
    const { status, html } = await client.get(url, { referer: this.baseUrl });
    if (status >= 400) throw new HttpStatusError(status);

    return html;
  }

  protected countProducts(products: FoundProduct[]) {
    this.countResponse(products.length ? "data" : "no_data");
    return products;
  }

  protected fail(outcome: "blocked" | "turnstile"): never {
    this.countResponse(outcome);
    throw new OnDemandError(outcome);
  }

  protected countResponse(outcome: OnDemandResponseOutcome) {
    this.metricsService.increment("responses", { outcome });
  }
}
