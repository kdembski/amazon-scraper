import type { Document, Element } from "domhandler";
import _ from "lodash";
import { detach, find, findAll, text } from "@/sites/shared/helpers/html";

export class AmazonPlpBuilder {
  stopAt = ["s-pagination-item", "MAIN-FEEDBACK"];

  build(document: Document, category: string) {
    const listItemSelector = "div[role='listitem'][data-component-type='s-search-result']";
    const items = findAll(listItemSelector, document);

    const isRedirected = !!find("[data-csa-c-content-id='correction-messages-aps-redirect']", document);
    const ads = isRedirected ? [] : _.compact(items.map((item) => this.buildItem(item, category)));

    const hasResults = !!find("[data-component-type='s-search-results']", document);
    const isEmpty = isRedirected || !!find("[data-csa-c-content-id='messaging-messages-no-results']", document);

    return {
      isValid: hasResults && (ads.length > 0 || isEmpty),
      ads,
      lastPage: this.buildLastPage(document),
    };
  }

  private buildItem(item: Element, category: string) {
    const asin = item.attribs["data-asin"];
    const image = detach(find("img", item)?.attribs.src);
    const name = text(find("a > h2 > span", item));

    if (!asin || !image || !name) return;

    return {
      asin,
      name,
      image,
      categoryName: category,
    };
  }

  private buildLastPage(document: Document) {
    const pages = findAll(".s-pagination-item", document)
      .map((item) => Number(text(item)?.trim()))
      .filter((page) => page > 0);
    return Math.max(1, ...pages);
  }
}
