import { randomBytes } from "node:crypto";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";
import { toSearchQuery } from "@/sites/shared/helpers/to-search-query";
import { CeneoSearchParser } from "@/sites/ceneo/CeneoSearchParser";
import { ComparisonSearchPageScraper } from "@/sites/shared/ComparisonSearchPageScraper";
import { ShopOfferParser } from "@/sites/shared/ShopOfferParser";

const BASE_URL = "https://www.ceneo.pl/";
const UNLOCK_URL = "https://www.ceneo.pl/Generate/F";

// Lower case, to replace the same headers of the fingerprint
const UNLOCK_HEADERS = {
  accept: "*/*",
  "x-requested-with": "XMLHttpRequest",
  origin: "https://www.ceneo.pl",
  referer: BASE_URL,
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-origin",
};

// Ceneo answers an unknown IP with a block page whose script posts a browser hash to /Generate/F;
// the cookies it sets then let the same IP through. A Turnstile page has no such form.
export class CeneoSearchPageScraper extends ComparisonSearchPageScraper {
  private parser: CeneoSearchParser;
  private randomHex: () => string;

  constructor(
    parser = new CeneoSearchParser(),
    reporter = new OnDemandPageReporter(),
    randomHex = () => randomBytes(16).toString("hex"),
    offerParser = new ShopOfferParser({
      offer: ".product-offers__list__item",
      shop: ".store-logo, .displayed-shop-name",
      price: ".product-offer__product__price .price",
    })
  ) {
    super(BASE_URL, offerParser, reporter);
    this.parser = parser;
    this.randomHex = randomHex;
  }

  async search(query: string, client: OnDemandClient) {
    const url = `${BASE_URL};szukaj-${toSearchQuery(query)}`;
    const html = await this.getPage(url, client);
    if (!this.parser.isBlocked(html)) return this.reporter.countProducts(this.parser.getProducts(html));

    const token = this.parser.getToken(html);
    if (!token) return this.reporter.fail("turnstile");

    const unlocked = (await this.unlock(token, client)) ? await this.getPage(url, client) : html;
    if (this.parser.isBlocked(unlocked)) {
      this.reporter.countUnlock("failed");
      return this.reporter.fail("blocked");
    }

    this.reporter.countUnlock("ok");
    return this.reporter.countProducts(this.parser.getProducts(unlocked));
  }

  private async unlock(token: string, client: OnDemandClient) {
    const form = { Hash: this.randomHex(), __RequestVerificationToken: token };
    const { status } = await client.post(UNLOCK_URL, form, UNLOCK_HEADERS);

    return status < 400;
  }
}
