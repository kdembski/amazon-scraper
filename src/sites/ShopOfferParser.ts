import { parseDocument } from "htmlparser2";
import { find, findAll, text } from "@/shared/utils/html";
import type { ProductOffer } from "@/shared/on-demand/on-demand.types";
import { toMarketplace } from "@/sites/toMarketplace";

type Selectors = { offer: string; shop: string; price: string; link: string };

// Shop offers of a price comparison's product page; a shop is a logo with its name as alt, or the name alone
export class ShopOfferParser {
  constructor(private selectors: Selectors) {}

  getOffers(html: string, pageUrl: string) {
    const offers: ProductOffer[] = [];
    for (const offer of findAll(this.selectors.offer, parseDocument(html))) {
      const price = this.toPrice(text(find(this.selectors.price, offer)) ?? "");
      if (!(price > 0)) continue;

      const shop = find(this.selectors.shop, offer);
      const name = (shop && find("img", shop)?.attribs.alt) || text(shop) || "";
      const link = find(this.selectors.link, offer)?.attribs.href ?? "";
      offers.push({ price, marketplace: toMarketplace(name), url: new URL(link, pageUrl).href });
    }

    return offers;
  }

  // "1 039,10 zł"
  private toPrice(value: string) {
    return Number(value.replace(/[^\d,]/g, "").replace(",", "."));
  }
}
