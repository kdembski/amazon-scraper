import { AmazonAdPrices } from "@/sites/amazon/pdp/AmazonAdPrices";
import { AmazonCountryPrice } from "@/sites/amazon/pdp/AmazonCountryPrice";
import { AmazonPdpCountryScraper } from "@/sites/amazon/pdp/AmazonPdpCountryScraper";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";
import type { AmazonCountryDto } from "@/sites/amazon/pdp/dtos/AmazonCountryDtos";
import type { AmazonCountryOutcome } from "@/sites/amazon/pdp/types/pdp.types";
import { AmazonPdpResultSender } from "@/sites/amazon/pdp/AmazonPdpResultSender";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { AdOutcome } from "@/shared/metrics/types/metrics.types";

export class AmazonPdpAdScraper {
  inFlight = 0;
  private countryScraper: AmazonPdpCountryScraper;
  private resultSender: AmazonPdpResultSender;
  private metricsService: MetricsService;

  constructor(
    countryScraper = new AmazonPdpCountryScraper(),
    resultSender = AmazonPdpResultSender.getInstance(),
    metricsService = MetricsService.getInstance()
  ) {
    this.countryScraper = countryScraper;
    this.resultSender = resultSender;
    this.metricsService = metricsService;
    metricsService.gauge("ads_in_flight", () => this.inFlight);
  }

  execute(ad: AmazonAdDto, countries: AmazonCountryDto[]) {
    const prices = new AmazonAdPrices(
      countries
        .map((country) => new AmazonCountryPrice(country, ad.skipRouteIds))
        .filter((price) => price.route)
    );
    if (prices.isEmpty) {
      this.metricsService.increment("ads", { outcome: "empty" });
      return Promise.resolve();
    }

    const startedAt = Date.now();
    let isDone = false;
    const isCancelled = () => isDone;
    this.inFlight++;

    return new Promise<void>((resolve) => {
      const scrapeCountry = async (price: AmazonCountryPrice) => {
        const outcome = await this.countryScraper.execute(price, ad, isCancelled);
        if (!outcome || isDone) return;
        const adOutcome = this.applyOutcome(price, outcome, prices, ad);
        if (!adOutcome) return;

        isDone = true;
        this.inFlight--;
        this.metricsService.increment("ads", { outcome: adOutcome });
        this.metricsService.increment("ad_duration_ms", {}, Date.now() - startedAt);
        resolve();
      };

      this.scrapeTiers(prices, scrapeCountry, isCancelled);
    });
  }

  // A country that falls back to a lower-priority route joins that tier
  private async scrapeTiers(
    prices: AmazonAdPrices,
    scrapeCountry: (price: AmazonCountryPrice) => Promise<void>,
    isCancelled: () => boolean
  ) {
    for (const priority of prices.priorities()) {
      await Promise.all(prices.pendingAt(priority).map(scrapeCountry));
      if (isCancelled()) return;
    }
  }

  // The outcome of the ad once it is decided
  private applyOutcome(
    price: AmazonCountryPrice,
    outcome: AmazonCountryOutcome,
    prices: AmazonAdPrices,
    ad: AmazonAdDto
  ): AdOutcome | undefined {
    if (outcome === "fallback") {
      this.metricsService.increment("route_fallback", { country: price.country.tld });
      price.nextRoute();
      return;
    }

    price.finish(outcome);

    if (prices.isDeleted) {
      this.resultSender.deleted(ad.id);
      return "deleted";
    }

    if (!prices.isDecided) return;

    const result = prices.toResult(ad.id);
    this.resultSender.prices(ad.id, result.prices, result.missingRouteIds);
    return result.prices.length ? "prices" : "empty";
  }
}
