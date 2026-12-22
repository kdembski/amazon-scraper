import { describe, expect, it } from "vitest";
import { CeneoSearchParser } from "@/sites/ceneo/CeneoSearchParser";

const row = (name: string, price: string, id = "1") =>
  `<div class="cat-prod-row js_category-list-item" data-productid="${id}" data-productminprice="${price}"><div class="cat-prod-row__body"><strong class="cat-prod-row__name"><a href="/1"><span>${name}</span></a></strong></div></div>`;

describe("CeneoSearchParser", () => {
  const parser = new CeneoSearchParser();

  it("reads the name and url of product rows", () => {
    const html = `<div>${row(" Transcend  SDXC 128GB ", "313.41")}${row("Lexar", "121", "2")}</div>`;

    expect(parser.getProducts(html)).toEqual([
      { name: "Transcend SDXC 128GB", url: "https://www.ceneo.pl/1" },
      { name: "Lexar", url: "https://www.ceneo.pl/2" },
    ]);
  });

  it("reads the photo of a row as an absolute url", () => {
    const html = row("Lexar", "121").replace(
      '<div class="cat-prod-row__body">',
      '<div class="cat-prod-row__body"><div class="cat-prod-row__foto"><a href="/1"><img src="//image.ceneostatic.pl/data/products/1/f-lexar.jpg" /></a></div>'
    );

    expect(parser.getProducts(html)).toEqual([
      { name: "Lexar", url: "https://www.ceneo.pl/1", image: "https://image.ceneostatic.pl/data/products/1/f-lexar.jpg" },
    ]);
  });

  it("reads the rating, recent purchases, shop count and parameters of a row", () => {
    const html = row("Sony WH-1000XM5", "1047")
      .replace('data-productminprice="1047"', 'data-productminprice="1047" data-productrecentlypurchased="20"')
      .replace(
        "</strong>",
        `</strong><div class="prod-review"><span class="product-score"> 4,9 <span class="screen-reader-text"> / <span>5</span></span></span>
        <span class="prod-review__qo"><a href="/1">11 opinii</a></span></div>
        <ul class="prod-params cat-prod-row__params"><li> Rodzaj: <a href="/x">Wokółuszne</a> </li><li> Czas pracy: <strong>30 h</strong> </li></ul>
        <span class="shop-numb">w 7 sklepach</span>`
      );

    expect(parser.getProducts(html)).toEqual([
      {
        name: "Sony WH-1000XM5",
        url: "https://www.ceneo.pl/1",
        rating: { average: 4.9, count: 11 },
        recentlyBought: 20,
        offerCount: 7,
        parameters: [
          { name: "Rodzaj", values: ["Wokółuszne"] },
          { name: "Czas pracy", values: ["30 h"] },
        ],
      },
    ]);
  });

  it("skips rows without a name, an id or a numeric price", () => {
    const html = `${row("", "10")}${row("Bad", "abc")}${row("No id", "10", "")}<div class="cat-prod-row"><strong class="cat-prod-row__name">No price</strong></div>`;

    expect(parser.getProducts(html)).toEqual([]);
  });

  it("skips rows without a price and promoted offers", () => {
    const html = `${row("Datalogic pasek »", "0")}${row("Oferta specjalna Ekspres DELONGHI", "3999")}${row("Lexar", "121")}`;

    expect(parser.getProducts(html)).toEqual([{ name: "Lexar", url: "https://www.ceneo.pl/1" }]);
  });

  it("treats a not-found page as not blocked and empty", () => {
    const html = '<div class="not-found"><h2>Brak wyników</h2></div>';

    expect(parser.isBlocked(html)).toBe(false);
    expect(parser.getProducts(html)).toEqual([]);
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
