import { randomBytes } from "node:crypto";
import { HttpStatusError } from "@/shared/http/HttpStatusError";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome, UnlockOutcome } from "@/shared/metrics/metrics.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { toSearchQuery } from "@/shared/on-demand/toSearchQuery";
import { CeneoSearchParser } from "@/sites/ceneo/CeneoSearchParser";
import { pickOffer } from "@/sites/pickOffer";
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
export class CeneoSearchPageScraper implements SearchPageScraper {
  constructor(
    private parser = new CeneoSearchParser(),
    private metricsService = MetricsService.getInstance(),
    private randomHex = () => randomBytes(16).toString("hex"),
    private offerParser = new ShopOfferParser({
      offer: ".product-offers__list__item",
      shop: ".store-logo, .displayed-shop-name",
      price: ".product-offer__product__price .price",
      link: "a.go-to-shop",
    })
  ) {}

  async search(query: string, client: OnDemandClient) {
    const url = `${BASE_URL};szukaj-${toSearchQuery(query)}`;
    const html = await this.getPage(url, client);
    if (!this.parser.isBlocked(html)) return this.read(html);

    const token = this.parser.getToken(html);
    if (!token) return this.fail("turnstile");

    const unlocked = await this.unlock(token, client) ? await this.getPage(url, client) : html;
    if (this.parser.isBlocked(unlocked)) {
      this.count("unlocks", "failed");
      return this.fail("blocked");
    }

    this.count("unlocks", "ok");
    return this.read(unlocked);
  }

  async getOffer(url: string, client: OnDemandClient) {
    const offers = this.offerParser.getOffers(await this.getPage(url, client), url);
    if (!offers.length) return this.fail("blocked");

    this.count("responses", "data");
    return pickOffer(offers);
  }

  private async getPage(url: string, client: OnDemandClient) {
    const { status, html } = await client.get(url, { referer: BASE_URL });
    if (status >= 400) throw new HttpStatusError(status);

    return html;
  }

  private async unlock(token: string, client: OnDemandClient) {
    const form = { Hash: this.randomHex(), __RequestVerificationToken: token };
    const { status } = await client.post(UNLOCK_URL, form, UNLOCK_HEADERS);

    return status < 400;
  }

  private read(html: string) {
    const products = this.parser.getProducts(html);
    this.count("responses", products.length ? "data" : "no_data");

    return products;
  }

  private fail(outcome: "blocked" | "turnstile"): never {
    this.count("responses", outcome);
    throw new OnDemandError(outcome);
  }

  private count(metric: "responses", outcome: OnDemandResponseOutcome): void;
  private count(metric: "unlocks", outcome: UnlockOutcome): void;
  private count(metric: string, outcome: string) {
    this.metricsService.increment(metric, { outcome });
  }
}
