import { HttpStatusError } from "@/shared/http/shared/HttpStatusError";
import type { SearchPageScraperI } from "@/shared/on-demand/interfaces/SearchPageScraperI";
import type { FoundProduct } from "@/shared/on-demand/types/on-demand.types";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";
import { pickOffer } from "@/sites/shared/helpers/pick-offer";
import type { ShopOfferParser } from "@/sites/shared/ShopOfferParser";

// Price comparison site; each site's page scraper extends it with its search
export abstract class ComparisonSearchPageScraper implements SearchPageScraperI {
  private baseUrl: string;
  private offerParser: ShopOfferParser;
  protected reporter: OnDemandPageReporter;

  constructor(
    baseUrl: string,
    offerParser: ShopOfferParser,
    reporter: OnDemandPageReporter
  ) {
    this.baseUrl = baseUrl;
    this.offerParser = offerParser;
    this.reporter = reporter;
  }

  abstract search(query: string, client: OnDemandClient): Promise<FoundProduct[]>;

  async getOffer(url: string, client: OnDemandClient, signal: AbortSignal) {
    const offers = this.offerParser.getOffers(await this.getPage(url, client, signal), url);
    if (!offers.length) return this.reporter.fail("blocked");

    this.reporter.countResponse("data");
    return pickOffer(offers);
  }

  protected async getPage(url: string, client: OnDemandClient, signal?: AbortSignal) {
    const { status, html } = await client.get(url, { referer: this.baseUrl, signal });
    if (status >= 400) throw new HttpStatusError(status);

    return html;
  }
}
