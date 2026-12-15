import { describe, expect, it } from "vitest";
import { SkapiecSearchParser } from "@/sites/skapiec/search/builders/SkapiecSearchParser";

const ld = (json: unknown) => `<script type="application/ld+json">${typeof json === "string" ? json : JSON.stringify(json)}</script>`;

const product = (name: string, offers: Record<string, unknown>) => ({ "@type": "Product", name, offers });

const itemList = (numberOfItems: number, products: unknown[] = []) =>
  ld({
    "@type": "ItemList",
    numberOfItems,
    itemListElement: products.map((item, i) => ({ "@type": "ListItem", position: i + 1, item })),
  });

describe("SkapiecSearchParser", () => {
  const parser = new SkapiecSearchParser();

  it("reads PLN products nested in the item list", () => {
    const html = itemList(376, [product("SanDisk &amp; Co", { lowPrice: 171.99, priceCurrency: "PLN", offerCount: 12 })]);

    expect(parser.getOffers(html)).toEqual([{ name: "SanDisk & Co", price: 171.99, offers: 12 }]);
  });

  it("leaves out the offer count when there is none", () => {
    const html = itemList(1, [product("Lexar", { lowPrice: 121, priceCurrency: "PLN" })]);

    expect(parser.getOffers(html)).toEqual([{ name: "Lexar", price: 121 }]);
  });

  it("skips non-PLN products, products without a price and broken JSON", () => {
    const html =
      itemList(2, [product("Euro", { lowPrice: 10, priceCurrency: "EUR" }), product("Free", { priceCurrency: "PLN" })]) +
      ld("{broken");

    expect(parser.getOffers(html)).toEqual([]);
  });

  it("reads products from several JSON-LD blocks", () => {
    const html = ld(product("A", { lowPrice: 1, priceCurrency: "PLN" })) + itemList(1, [product("B", { lowPrice: 2, priceCurrency: "PLN" })]);

    expect(parser.getOffers(html).map(({ name }) => name)).toEqual(["A", "B"]);
  });

  it("is a results page with numberOfItems 0", () => {
    expect(parser.isResultsPage(itemList(0))).toBe(true);
  });

  it("is not a results page without an item list", () => {
    expect(parser.isResultsPage(`<html><title>Skąpiec</title>${ld({ "@type": "Organization" })}</html>`)).toBe(false);
  });

  it("is not a results page when numberOfItems is not a number", () => {
    expect(parser.isResultsPage(ld({ "@type": "ItemList" }))).toBe(false);
  });
});
