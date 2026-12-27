import { AmazonPageReader } from "@/sites/amazon/shared/AmazonPageReader";
import { AmazonService } from "@/sites/amazon/shared/AmazonService";
import { AmazonAodAdBuilder } from "@/sites/amazon/pdp/builders/AmazonAodAdBuilder";
import { AmazonAwdAdBuilder } from "@/sites/amazon/pdp/builders/AmazonAwdAdBuilder";
import { AmazonTwisterAdBuilder } from "@/sites/amazon/pdp/builders/AmazonTwisterAdBuilder";
import type { AmazonCountryPrice } from "@/sites/amazon/pdp/AmazonCountryPrice";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";
import type { AmazonCountryOutcome } from "@/sites/amazon/pdp/types/pdp.types";
import type { AmazonAdBuilderI } from "@/sites/amazon/pdp/interfaces/AmazonAdBuilderI";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { ItemOutcome } from "@/sites/amazon/shared/types/amazon.types";

type FetchResult =
  | { ok: true; data: string }
  | { ok: false; status?: number };

export class AmazonPdpCountryScraper {
  private amazonService: AmazonService;
  private builders: Record<string, AmazonAdBuilderI>;
  private metricsService: MetricsService;
  private pageReader: AmazonPageReader;

  constructor(
    amazonService = AmazonService.getInstance(),
    builders: Record<string, AmazonAdBuilderI> = {
      aod: new AmazonAodAdBuilder(),
      twister: new AmazonTwisterAdBuilder(),
      awd: new AmazonAwdAdBuilder(),
    },
    metricsService = MetricsService.getInstance(),
    pageReader = new AmazonPageReader("pdp", "parse_error", metricsService)
  ) {
    this.amazonService = amazonService;
    this.builders = builders;
    this.metricsService = metricsService;
    this.pageReader = pageReader;
  }

  async execute(
    price: AmazonCountryPrice,
    ad: AmazonAdDto,
    isCancelled: () => boolean
  ): Promise<AmazonCountryOutcome | undefined> {
    const builder = this.builders[price.route!.pdpSource] ?? this.builders.aod;

    while (!isCancelled()) {
      const result = await this.fetch(builder, ad, price, isCancelled);
      if (isCancelled()) return;

      const outcome = this.toOutcome(result, price, builder);
      if (outcome) {
        if (price.isFallingBack) return "fallback";

        this.countItem(price, outcome);
        return outcome;
      }

      price.retry.fail();
      if (price.retry.isExhausted) {
        this.countItem(price, "given_up");
        return "given_up";
      }

      await price.retry.wait();
    }
  }

  private async fetch(
    builder: AmazonAdBuilderI,
    ad: AmazonAdDto,
    price: AmazonCountryPrice,
    isCancelled: () => boolean
  ): Promise<FetchResult> {
    const { url, referer } = builder.buildUrl(price.country, ad);

    try {
      const data = await this.amazonService.get(url, referer, {
        proxyType: price.route!.proxyType,
        stopAt: builder.stopAt,
        isCancelled,
      });
      return { ok: true, data: data ?? "" };
    } catch (e: any) {
      return { ok: false, status: e?.status };
    }
  }

  private toOutcome(
    result: FetchResult,
    price: AmazonCountryPrice,
    builder: AmazonAdBuilderI
  ): ItemOutcome | undefined {
    if (!result.ok) {
      if (result.status !== 404) return;
      if (builder.notFoundIsNoData) {
        price.markMissing();
        return "no_data";
      }
      return price.registerNotFound() ? "deleted" : undefined;
    }

    const ad = this.pageReader.read(result.data, {
      country: price.country.tld,
      trim: (html) => builder.trimHtml(html),
      build: (document) => builder.build(document),
      hasData: (page) => !!page.price,
    });
    if (!ad) return;

    price.setResult(ad.price, ad.shippedByAmazon);
    return ad.price ? "data" : "no_data";
  }

  private countItem(price: AmazonCountryPrice, outcome: ItemOutcome) {
    const labels = { country: price.country.tld, outcome };
    const attempts = price.pastAttempts + (outcome === "given_up" ? price.retry.failed : price.retry.failed + 1);
    this.metricsService.increment("items", labels);
    this.metricsService.increment("item_attempts", labels, attempts);
  }
}
