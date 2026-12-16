import { parseDocument } from "htmlparser2";
import { find, findAll, text } from "@/shared/utils/html";
import type { SearchOffer } from "@/shared/on-demand/on-demand.types";

export class CeneoSearchParser {
  getOffers(html: string): SearchOffer[] {
    const offers: SearchOffer[] = [];
    for (const card of findAll("div.cat-prod-row[data-productminprice]", parseDocument(html))) {
      const price = Number(card.attribs["data-productminprice"]);
      const name = text(find(".cat-prod-row__name", card))?.replace(/\s+/g, " ").trim();
      if (name && price > 0 && !name.startsWith("Oferta specjalna")) offers.push({ name, price });
    }

    return offers;
  }

  // A search page has product rows or, without results, the not-found box; any other page is a block page
  isBlocked(html: string) {
    return !/cat-prod-row|class="not-found/.test(html);
  }

  getToken(html: string) {
    return find('input[name="__RequestVerificationToken"]', parseDocument(html))?.attribs.value;
  }
}
