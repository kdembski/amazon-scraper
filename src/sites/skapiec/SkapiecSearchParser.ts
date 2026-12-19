import { textContent } from "domutils";
import { parseDocument } from "htmlparser2";
import { findAll, text } from "@/shared/utils/html";
import type { FoundProduct } from "@/shared/on-demand/on-demand.types";

type JsonLdNode = {
  "@type"?: string;
  name?: string;
  url?: string;
  image?: unknown;
  numberOfItems?: unknown;
  offers?: { lowPrice?: unknown; offerCount?: number; priceCurrency?: string };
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
    const nodes: JsonLdNode[] = [];
    const collect = (value: unknown) => {
      if (typeof value !== "object" || value === null) return;

      nodes.push(value as JsonLdNode);
      Object.values(value).forEach(collect);
    };

    for (const script of findAll('script[type="application/ld+json"]', parseDocument(html))) {
      try {
        collect(JSON.parse(text(script) ?? ""));
      } catch {
        continue;
      }
    }
    return nodes;
  }

  private getProduct({ name, url, image, offers }: JsonLdNode): FoundProduct | undefined {
    if (!name || !url || offers?.priceCurrency !== "PLN" || typeof offers.lowPrice !== "number") return;

    const product: FoundProduct = { name: textContent(parseDocument(name)), url };
    if (typeof image === "string") product.image = image;
    if (offers.offerCount !== undefined) product.offers = offers.offerCount;
    return product;
  }
}
