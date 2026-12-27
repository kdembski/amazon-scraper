import { randomBytes } from "node:crypto";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { UnlockOutcome } from "@/shared/metrics/metrics.types";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { toSearchQuery } from "@/shared/on-demand/toSearchQuery";
import { CeneoSearchParser } from "@/sites/ceneo/CeneoSearchParser";
import { ComparisonSearchPageScraper } from "@/sites/ComparisonSearchPageScraper";
import { ShopOfferParser } from "@/sites/ShopOfferParser";

const BASE_URL = "https://www.ceneo.pl/";
const UNLOCK_URL = "https://www.ceneo.pl/Generate/F";

const UNLOCK_HEADERS = {
  Accept: "*/*",
  "X-Requested-With": "XMLHttpRequest",
  Origin: "https://www.ceneo.pl",
  Referer: BASE_URL,
  "Sec-Fetch-Dest": "empty",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Site": "same-origin",
};

// Ceneo answers an unknown IP with a block page whose script posts a browser hash to /Generate/F;
// the cookies it sets then let the same IP through. A Turnstile page has no such form.
export class CeneoSearchPageScraper extends ComparisonSearchPageScraper {
  constructor(
    private parser = new CeneoSearchParser(),
    metricsService = MetricsService.getInstance(),
    private randomHex = () => randomBytes(16).toString("hex"),
    offerParser = new ShopOfferParser({
      offer: ".product-offers__list__item",
      shop: ".store-logo, .displayed-shop-name",
      price: ".product-offer__product__price .price",
    })
  ) {
    super(BASE_URL, offerParser, metricsService);
  }

  async search(query: string, client: OnDemandClient) {
    const url = `${BASE_URL};szukaj-${toSearchQuery(query)}`;
    const html = await this.getPage(url, client);
    if (!this.parser.isBlocked(html)) return this.read(html);

    const token = this.parser.getToken(html);
    if (!token) return this.fail("turnstile");

    const unlocked = await this.unlock(token, client) ? await this.getPage(url, client) : html;
    if (this.parser.isBlocked(unlocked)) {
      this.countUnlock("failed");
      return this.fail("blocked");
    }

    this.countUnlock("ok");
    return this.read(unlocked);
  }

  private async unlock(token: string, client: OnDemandClient) {
    const form = { Hash: this.randomHex(), __RequestVerificationToken: token };
    const { status } = await client.post(UNLOCK_URL, form, UNLOCK_HEADERS);

    return status < 400;
  }

  private read(html: string) {
    const products = this.parser.getProducts(html);
    this.countResponse(products.length ? "data" : "no_data");

    return products;
  }

  private countUnlock(outcome: UnlockOutcome) {
    this.metricsService.increment("unlocks", { outcome });
  }
}
