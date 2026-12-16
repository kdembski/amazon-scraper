import { describe, expect, it } from "vitest";
import { CeneoSearchParser } from "@/sites/ceneo/CeneoSearchParser";

const row = (name: string, price: string) =>
  `<div class="cat-prod-row js_category-list-item" data-productminprice="${price}"><div class="cat-prod-row__body"><strong class="cat-prod-row__name"><a href="/1"><span>${name}</span></a></strong></div></div>`;

describe("CeneoSearchParser", () => {
  const parser = new CeneoSearchParser();

  it("reads the name and min price of product rows", () => {
    const html = `<div>${row(" Transcend  SDXC 128GB ", "313.41")}${row("Lexar", "121")}</div>`;

    expect(parser.getOffers(html)).toEqual([
      { name: "Transcend SDXC 128GB", price: 313.41 },
      { name: "Lexar", price: 121 },
    ]);
  });

  it("skips rows without a name or a numeric price", () => {
    const html = `${row("", "10")}${row("Bad", "abc")}<div class="cat-prod-row"><strong class="cat-prod-row__name">No price</strong></div>`;

    expect(parser.getOffers(html)).toEqual([]);
  });

  it("skips rows without a price and promoted offers", () => {
    const html = `${row("Datalogic pasek »", "0")}${row("Oferta specjalna Ekspres DELONGHI", "3999")}${row("Lexar", "121")}`;

    expect(parser.getOffers(html)).toEqual([{ name: "Lexar", price: 121 }]);
  });

  it("treats a not-found page as not blocked and empty", () => {
    const html = '<div class="not-found"><h2>Brak wyników</h2></div>';

    expect(parser.isBlocked(html)).toBe(false);
    expect(parser.getOffers(html)).toEqual([]);
  });

  it("treats a results page as not blocked", () => {
    expect(parser.isBlocked(row("Lexar", "121"))).toBe(false);
  });

  it("treats any other page as blocked and reads its token", () => {
    const html = '<form><input name="__RequestVerificationToken" type="hidden" value="t0k"></form>';

    expect(parser.isBlocked(html)).toBe(true);
    expect(parser.getToken(html)).toBe("t0k");
  });

  it("has no token on a Turnstile page", () => {
    expect(parser.getToken('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>')).toBeUndefined();
  });
});
