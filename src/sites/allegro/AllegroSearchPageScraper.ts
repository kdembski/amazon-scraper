import type { SearchPageScraperI } from "@/shared/on-demand/interfaces/SearchPageScraperI";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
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
    reporter = new OnDemandPageReporter()
  ) {
    this.browser = browser;
    this.parser = parser;
    this.reporter = reporter;
  }

  async search(query: string, { signal }: OnDemandClient) {
    // New items only, like the shops on Ceneo and Skąpiec
    const html = await this.getPage(`${LISTING_URL}${toSearchQuery(query)}&stan=nowe`, signal);
    if (!this.parser.isListing(html)) return this.reporter.fail("blocked");

    return this.reporter.countProducts(this.parser.getProducts(html));
  }

  // Every product carries its offer from the listing
  async getOffer() {
    return undefined;
  }

  private async getPage(url: string, signal?: AbortSignal) {
    try {
      return await this.browser.getPage(url, signal);
    } catch (e) {
      if (e instanceof OnDemandError) this.reporter.countResponse(e.code === "captcha" ? "captcha" : "blocked");
      throw e;
    }
  }
}
