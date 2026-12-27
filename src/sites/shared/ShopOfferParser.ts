import { parseDocument } from "htmlparser2";
import { find, findAll, text } from "@/sites/shared/helpers/html";
import type { ProductOffer } from "@/shared/on-demand/types/on-demand.types";
import { toMarketplace } from "@/sites/shared/helpers/to-marketplace";

type Selectors = { offer: string; shop: string; price: string };

// Shop offers of a price comparison's product page; a shop is a logo with its name as alt, or the name alone
export class ShopOfferParser {
  private selectors: Selectors;

  constructor(selectors: Selectors) {
    this.selectors = selectors;
  }

  getOffers(html: string, pageUrl: string) {
    const offers: ProductOffer[] = [];
    for (const offer of findAll(this.selectors.offer, parseDocument(html))) {
      const price = this.toPrice(text(find(this.selectors.price, offer)) ?? "");
      if (!(price > 0)) continue;

      const shop = find(this.selectors.shop, offer);
      const name = (shop && find("img", shop)?.attribs.alt) || text(shop) || "";
      offers.push({ price, marketplace: toMarketplace(name), url: pageUrl });
    }

    return offers;
  }

  // "1 039,10 zł"
  private toPrice(value: string) {
    return Number(value.replace(/[^\d,]/g, "").replace(",", "."));
  }
}
