import { textContent } from "domutils";
import { parseDocument } from "htmlparser2";
import { getJsonNodes } from "@/shared/utils/getJsonNodes";
import type { FoundProduct } from "@/shared/on-demand/on-demand.types";

type JsonLdNode = {
  "@type"?: string;
  name?: string;
  url?: string;
  image?: unknown;
  numberOfItems?: unknown;
  offers?: { lowPrice?: unknown; priceCurrency?: string; offerCount?: unknown };
  aggregateRating?: { ratingValue?: unknown; ratingCount?: unknown };
};

// Skąpiec lists its search results as JSON-LD products with an AggregateOffer each, nested in an ItemList
export class SkapiecSearchParser {
  getProducts(html: string): FoundProduct[] {
    return this.getNodes(html)
      .filter((node) => node["@type"] === "Product")
      .flatMap((node) => this.getProduct(node) ?? []);
  }

  // Also true without results (numberOfItems 0); a block page has no ItemList
  isResultsPage(html: string) {
    return this.getNodes(html).some(
      (node) => node["@type"] === "ItemList" && typeof node.numberOfItems === "number"
    );
  }

  private getNodes(html: string) {
    return getJsonNodes<JsonLdNode>(html, 'script[type="application/ld+json"]');
  }

  private getProduct({ name, url, image, offers, aggregateRating }: JsonLdNode): FoundProduct | undefined {
    if (!name || !url || offers?.priceCurrency !== "PLN" || typeof offers.lowPrice !== "number") return;

    const product: FoundProduct = { name: textContent(parseDocument(name)), url };
    if (typeof image === "string") product.image = image.replace(/^http:/, "https:");

    const average = Number(aggregateRating?.ratingValue);
    const count = Number(aggregateRating?.ratingCount);
    if (average > 0 && count > 0) product.rating = { average, count };

    const offerCount = Number(offers.offerCount);
    if (offerCount > 0) product.offerCount = offerCount;
    return product;
  }
}
