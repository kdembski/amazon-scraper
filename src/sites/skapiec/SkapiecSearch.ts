import { HttpStatusError } from "@/shared/http/HttpStatusError";
import type { SearchSite } from "@/shared/interfaces/SearchSite";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome } from "@/shared/metrics/metrics.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { ProxySession } from "@/shared/on-demand/ProxySession";
import { toSearchQuery } from "@/shared/on-demand/toSearchQuery";
import { SkapiecSearchParser } from "@/sites/skapiec/SkapiecSearchParser";

const BASE_URL = "https://www.skapiec.pl/";

export class SkapiecSearch implements SearchSite {
  constructor(
    private parser = new SkapiecSearchParser(),
    private metricsService = MetricsService.getInstance()
  ) {}

  async search(query: string, session: ProxySession) {
    const url = `${BASE_URL}szukaj?query=${toSearchQuery(query)}`;
    const { status, html } = await session.get(url, { referer: BASE_URL });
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
