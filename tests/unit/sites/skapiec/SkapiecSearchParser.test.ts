import { describe, expect, it } from "vitest";
import { SkapiecSearchParser } from "@/sites/skapiec/SkapiecSearchParser";

const ld = (json: unknown) => `<script type="application/ld+json">${typeof json === "string" ? json : JSON.stringify(json)}</script>`;

const product = (name: string, offers: Record<string, unknown>) => ({ "@type": "Product", name, url, offers });
const url = "https://www.skapiec.pl/site/cat/1/comp/1";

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

    expect(parser.getProducts(html)).toEqual([{ name: "SanDisk & Co", url, offerCount: 12 }]);
  });

  it("reads the rating of a product", () => {
    const aggregateRating = { "@type": "AggregateRating", ratingValue: 4.5, ratingCount: 6, reviewCount: 6 };
    const html = itemList(1, [{ ...product("Lexar", { lowPrice: 121, priceCurrency: "PLN" }), aggregateRating }]);

    expect(parser.getProducts(html)).toEqual([{ name: "Lexar", url, rating: { average: 4.5, count: 6 } }]);
  });

  it("reads the image of a product", () => {
    const image = "https://ocdn.eu/photo-offers-prod/offers/1.webp";
    const html = itemList(1, [{ ...product("Lexar", { lowPrice: 121, priceCurrency: "PLN" }), image }]);

    expect(parser.getProducts(html)).toEqual([{ name: "Lexar", url, image }]);
  });

  it("reads an http image over https", () => {
    const image = "http://ocdn.eu/skapiec-products/images/1.jpg";
    const html = itemList(1, [{ ...product("Lexar", { lowPrice: 121, priceCurrency: "PLN" }), image }]);

    expect(parser.getProducts(html)[0].image).toBe("https://ocdn.eu/skapiec-products/images/1.jpg");
  });

  it("skips non-PLN products, products without a price or a url and broken JSON", () => {
    const html =
      itemList(2, [product("Euro", { lowPrice: 10, priceCurrency: "EUR" }), product("Free", { priceCurrency: "PLN" }), { ...product("No url", { lowPrice: 1, priceCurrency: "PLN" }), url: undefined }]) +
      ld("{broken");

    expect(parser.getProducts(html)).toEqual([]);
  });

  it("reads products from several JSON-LD blocks", () => {
    const html = ld(product("A", { lowPrice: 1, priceCurrency: "PLN" })) + itemList(1, [product("B", { lowPrice: 2, priceCurrency: "PLN" })]);

    expect(parser.getProducts(html).map(({ name }) => name)).toEqual(["A", "B"]);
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
