import { HttpStatusError } from "@/shared/http/HttpStatusError";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome } from "@/shared/metrics/metrics.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { toSearchQuery } from "@/shared/on-demand/toSearchQuery";
import { SkapiecSearchParser } from "@/sites/skapiec/search/builders/SkapiecSearchParser";

const BASE_URL = "https://www.skapiec.pl/";

export class SkapiecSearchPageScraper implements SearchPageScraper {
  constructor(
    private parser = new SkapiecSearchParser(),
    private metricsService = MetricsService.getInstance()
  ) {}

  async execute(query: string, client: OnDemandClient) {
    const url = `${BASE_URL}szukaj?query=${toSearchQuery(query)}`;
    const { status, html } = await client.get(url, { referer: BASE_URL });
    if (status >= 400) throw new HttpStatusError(status);

    if (!this.parser.isResultsPage(html)) {
      this.count("blocked");
      throw new OnDemandError("blocked");
    }

    const offers = this.parser.getOffers(html);
    this.count(offers.length ? "data" : "no_data");
    return offers;
  }

  private count(outcome: OnDemandResponseOutcome) {
    this.metricsService.increment("responses", { outcome });
  }
}
