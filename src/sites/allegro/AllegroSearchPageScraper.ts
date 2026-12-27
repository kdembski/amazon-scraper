import type { SearchPageScraperI } from "@/shared/on-demand/interfaces/SearchPageScraperI";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";
import { toSearchQuery } from "@/sites/shared/helpers/to-search-query";
import { AllegroBrowser } from "@/sites/allegro/AllegroBrowser";
import { AllegroSearchParser } from "@/sites/allegro/AllegroSearchParser";

const LISTING_URL = "https://allegro.pl/listing?string=";

// Reads through AllegroBrowser, not the on-demand client: Allegro needs a real browser
export class AllegroSearchPageScraper implements SearchPageScraperI {
  private browser: AllegroBrowser;
  private parser: AllegroSearchParser;
  private reporter: OnDemandPageReporter;

  constructor(
    browser = AllegroBrowser.getInstance(),
    parser = new AllegroSearchParser(),
    metricsService = MetricsService.getInstance(),
    reporter = new OnDemandPageReporter(metricsService)
  ) {
    this.browser = browser;
    this.parser = parser;
    this.reporter = reporter;
  }

  async search(query: string) {
    // New items only, like the shops on Ceneo and Skąpiec
    const html = await this.getPage(`${LISTING_URL}${toSearchQuery(query)}&stan=nowe`);
    if (!this.parser.isListing(html)) return this.reporter.fail("blocked");

    return this.reporter.countProducts(this.parser.getProducts(html));
  }

  // Every product carries its offer from the listing
  async getOffer() {
    return undefined;
  }

  private async getPage(url: string) {
    try {
      return await this.browser.getPage(url);
    } catch (e) {
      if (e instanceof OnDemandError) this.reporter.countResponse(e.code === "captcha" ? "captcha" : "blocked");
      throw e;
    }
  }
}
