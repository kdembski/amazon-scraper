import type { Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import _ from "lodash";
import { find, findAll, text } from "@/shared/utils/html";
import type { FoundProduct } from "@/shared/on-demand/on-demand.types";

const BASE_URL = "https://www.ceneo.pl/";

// First number of a text: "4,9" → 4.9, "11 opinii" → 11, "w 7 sklepach" → 7
const toNumber = (value?: string) => Number(/\d+(,\d+)?/.exec(value ?? "")?.[0].replace(",", "."));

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
      products.push({ ...product, ..._.omitBy(this.getDetails(card), _.isUndefined) });
    }

    return products;
  }

  private getDetails(card: Element) {
    const average = toNumber(text(find(".product-score", card)));
    const count = toNumber(text(find(".prod-review__qo", card)));
    const recentlyBought = Number(card.attribs["data-productrecentlypurchased"]);
    const offerCount = toNumber(text(find(".shop-numb", card)));
    const parameters = findAll(".prod-params li", card).flatMap((item) => {
      const [name, ...value] = (text(item) ?? "").replace(/\s+/g, " ").split(":");
      const values = [value.join(":").trim()];
      return name.trim() && values[0] ? { name: name.trim(), values } : [];
    });

    return {
      rating: average > 0 && count > 0 ? { average, count } : undefined,
      recentlyBought: recentlyBought > 0 ? recentlyBought : undefined,
      offerCount: offerCount > 0 ? offerCount : undefined,
      parameters: parameters.length ? parameters : undefined,
    };
  }

  // A search page has product rows or, without results, the not-found box; any other page is a block page
  isBlocked(html: string) {
    return !/cat-prod-row|class="not-found/.test(html);
  }

  getToken(html: string) {
    return find('input[name="__RequestVerificationToken"]', parseDocument(html))?.attribs.value;
  }
}
