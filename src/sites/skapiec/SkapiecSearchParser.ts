import { textContent } from "domutils";
import { parseDocument } from "htmlparser2";
import { getJsonNodes } from "@/sites/shared/helpers/get-json-nodes";
import type { FoundProduct } from "@/shared/on-demand/types/on-demand.types";
import { toProductDetails } from "@/sites/shared/helpers/to-product-details";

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

    const details = toProductDetails({
      average: Number(aggregateRating?.ratingValue),
      count: Number(aggregateRating?.ratingCount),
      offerCount: Number(offers.offerCount),
    });
    return { ...product, ...details };
  }
}
