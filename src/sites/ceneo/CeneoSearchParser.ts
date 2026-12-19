import { parseDocument } from "htmlparser2";
import { find, findAll, text } from "@/shared/utils/html";
import type { FoundProduct } from "@/shared/on-demand/on-demand.types";

const BASE_URL = "https://www.ceneo.pl/";

export class CeneoSearchParser {
  getProducts(html: string) {
    const products: FoundProduct[] = [];
    for (const card of findAll("div.cat-prod-row[data-productminprice]", parseDocument(html))) {
      const id = card.attribs["data-productid"];
      const price = Number(card.attribs["data-productminprice"]);
      const name = text(find(".cat-prod-row__name", card))?.replace(/\s+/g, " ").trim();
      if (!id || !name || !(price > 0) || name.startsWith("Oferta specjalna")) continue;

      const product: FoundProduct = { name, url: `${BASE_URL}${id}` };
      const image = find(".cat-prod-row__foto img", card)?.attribs.src;
      if (image) product.image = new URL(image, BASE_URL).href;
      products.push(product);
    }

    return products;
  }

  // A search page has product rows or, without results, the not-found box; any other page is a block page
  isBlocked(html: string) {
    return !/cat-prod-row|class="not-found/.test(html);
  }

  getToken(html: string) {
    return find('input[name="__RequestVerificationToken"]', parseDocument(html))?.attribs.value;
  }
}
