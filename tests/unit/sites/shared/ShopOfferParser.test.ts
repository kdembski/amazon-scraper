import { describe, expect, it } from "vitest";
import { ShopOfferParser } from "@/sites/shared/ShopOfferParser";

const pageUrl = "https://shop.test/1";
const row = (shop: string, price: string, link = "") => `<li><b>${shop}</b><i>${price}</i>${link}</li>`;

describe("ShopOfferParser", () => {
  const parser = new ShopOfferParser({ offer: "li", shop: "b", price: "i" });

  it("reads the shop from the logo or its text, and the price", () => {
    const html = row('<img alt="Amazon.pl">', "1 039<!-- -->,10 zł") + row("Allegro", "55,99") + row("<img>", "828 zł");

    expect(parser.getOffers(html, pageUrl)).toEqual([
      { marketplace: "amazon", price: 1039.1, url: pageUrl },
      { marketplace: "allegro", price: 55.99, url: pageUrl },
      { marketplace: "other", price: 828, url: pageUrl },
    ]);
  });

  it("links the product page, not the redirect to the shop", () => {
    const html = row("Allegro", "10", '<a href="/Click/Offer/?e=x&amp;a=2"></a>');

    expect(parser.getOffers(html, pageUrl).map(({ url }) => url)).toEqual([pageUrl]);
  });

  it("skips offers without a price", () => {
    expect(parser.getOffers(row("Allegro", "") + row("Empik.com", "brak"), pageUrl)).toEqual([]);
  });
});
