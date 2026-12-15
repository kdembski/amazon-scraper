import { textContent } from "domutils";
import { parseDocument } from "htmlparser2";
import { findAll, text } from "@/shared/utils/html";
import type { SearchOffer } from "@/shared/on-demand/on-demand.types";

type JsonLdNode = {
  "@type"?: string;
  name?: string;
  numberOfItems?: unknown;
  offers?: { lowPrice?: unknown; offerCount?: number; priceCurrency?: string };
};

// Skąpiec lists its search results as JSON-LD products with an AggregateOffer each, nested in an ItemList
export class SkapiecSearchParser {
  getOffers(html: string): SearchOffer[] {
    return this.getNodes(html)
      .filter((node) => node["@type"] === "Product")
      .flatMap((node) => this.getOffer(node) ?? []);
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

  private getOffer({ name, offers }: JsonLdNode): SearchOffer | undefined {
    if (!name || offers?.priceCurrency !== "PLN" || typeof offers.lowPrice !== "number") return;

    const offer: SearchOffer = { name: textContent(parseDocument(name)), price: offers.lowPrice };
    if (offers.offerCount !== undefined) offer.offers = offers.offerCount;
    return offer;
  }
}
