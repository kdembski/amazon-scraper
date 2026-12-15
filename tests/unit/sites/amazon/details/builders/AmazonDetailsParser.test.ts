import { describe, expect, it } from "vitest";
import { AmazonDetailsParser, MAX_DETAILS_LENGTH } from "@/sites/amazon/details/builders/AmazonDetailsParser";

describe("AmazonDetailsParser", () => {
  const parser = new AmazonDetailsParser();

  it("reads the sections as labelled lines in the server's order", () => {
    const html = `
      <div id="feature-bullets"><ul><li>A</li><li>B<script>var x = 1;</script></li></ul><style>.a{}</style></div>
      <span id="productTitle">  Kapsułki  </span>
      <a id="bylineInfo">Marka: Greensen</a>`;

    expect(parser.getDetails(html)).toBe("Tytuł: Kapsułki\nMarka: Marka: Greensen\nCechy: A B");
  });

  it("keeps adjacent cells as separate words and drops direction marks", () => {
    const html = `<table id="productDetails_techSpec_section_1"></table><div id="prodDetails"><table><tr><th>Marka</th><td>\u200eGreensen\u200f</td></tr></table></div>`;

    expect(parser.getDetails(html)).toBe("Szczegóły: Marka Greensen");
  });

  it("reads the title once when #title wraps #productTitle", () => {
    const html = `<div id="title"><span id="productTitle"> Kapsułki </span></div>`;

    expect(parser.getDetails(html)).toBe("Tytuł: Kapsułki");
  });

  it("skips missing and empty sections", () => {
    expect(parser.getDetails('<span id="title"> X </span><div id="productDescription">  </div>')).toBe("Tytuł: X");
  });

  it("caps details at 4000 characters", () => {
    const html = `<div id="productDescription">${"słowo ".repeat(1000)}</div>`;

    expect(MAX_DETAILS_LENGTH).toBe(4000);
    expect(parser.getDetails(html)).toHaveLength(4000);
  });

  it.each([
    ['<span id="productTitle">X</span>', true],
    ["<span id='title'>X</span>", true],
    ["<div>dog page</div>", false],
  ])("tells a product page %s", (html, expected) => {
    expect(parser.isProductPage(html)).toBe(expected);
  });
});
