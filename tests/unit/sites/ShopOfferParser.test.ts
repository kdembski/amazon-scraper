import { describe, expect, it } from "vitest";
import { ShopOfferParser } from "@/sites/ShopOfferParser";

const row = (shop: string, price: string) => `<li><b>${shop}</b><i>${price}</i></li>`;

describe("ShopOfferParser", () => {
  const parser = new ShopOfferParser({ offer: "li", shop: "b", price: "i" });

  it("reads the shop from the logo or its text, and the price", () => {
    const html = row('<img alt="Amazon.pl">', "1 039<!-- -->,10 zł") + row("Allegro", "55,99") + row("<img>", "828 zł");

    expect(parser.getOffers(html)).toEqual([
      { marketplace: "amazon", price: 1039.1 },
      { marketplace: "allegro", price: 55.99 },
      { marketplace: "other", price: 828 },
    ]);
  });

  it("skips offers without a price", () => {
    expect(parser.getOffers(row("Allegro", "") + row("Empik.com", "brak"))).toEqual([]);
  });
});
