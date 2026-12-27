import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome } from "@/shared/metrics/metrics.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import { toSearchQuery } from "@/shared/on-demand/toSearchQuery";
import { AllegroBrowser } from "@/sites/allegro/AllegroBrowser";
import { AllegroSearchParser } from "@/sites/allegro/AllegroSearchParser";

const LISTING_URL = "https://allegro.pl/listing?string=";

// Reads through AllegroBrowser, not the on-demand client: Allegro needs a real browser
export class AllegroSearchPageScraper implements SearchPageScraper {
  constructor(
    private browser = AllegroBrowser.getInstance(),
    private parser = new AllegroSearchParser(),
    private metricsService = MetricsService.getInstance()
  ) {}

  async search(query: string) {
    // New items only, like the shops on Ceneo and Skąpiec
    const html = await this.getPage(`${LISTING_URL}${toSearchQuery(query)}&stan=nowe`);
    if (!this.parser.isListing(html)) {
      this.countResponse("blocked");
      throw new OnDemandError("blocked");
    }

    const products = this.parser.getProducts(html);
    this.countResponse(products.length ? "data" : "no_data");
    return products;
  }

  // Every product carries its offer from the listing
  async getOffer() {
    return undefined;
  }

  private async getPage(url: string) {
    try {
      return await this.browser.getPage(url);
    } catch (e) {
      if (e instanceof OnDemandError) this.countResponse(e.code === "captcha" ? "captcha" : "blocked");
      throw e;
    }
  }

  private countResponse(outcome: OnDemandResponseOutcome) {
    this.metricsService.increment("responses", { outcome });
  }
}
