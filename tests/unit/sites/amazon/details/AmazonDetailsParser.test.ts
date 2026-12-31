import { describe, expect, it } from "vitest";
import { AmazonDetailsParser } from "@/sites/amazon/details/AmazonDetailsParser";

const row = (name: string, value: string) => `<tr><th class="prodDetSectionEntry"> ${name} </th><td> ${value} </td></tr>`;
const cellRow = (name: string, value: string) => `<tr><td><span>${name}</span></td><td><span>${value}</span></td></tr>`;
const gridRow = (name: string, value: string) => `
  <div class="a-fixed-left-grid product-facts-detail"><div class="a-fixed-left-grid-inner">
    <div class="a-fixed-left-grid-col a-col-left"><span class="a-color-base">${name}</span></div>
    <div class="a-fixed-left-grid-col a-col-right"><span class="a-color-base">${value}</span></div>
  </div></div>`;

describe("AmazonDetailsParser", () => {
  const parser = new AmazonDetailsParser();
  const facts = (html: string) => parser.getPage(html).facts;

  it("reads the overview rows without the expander link", () => {
    const html = `
      <div id="productOverview_feature_div">
        <div id="poExpander"><table>${cellRow("Marka", "DKNY")}${cellRow("Kolor", "Poseidon")}</table></div>
        <a>Pokaż więcej</a>
      </div>`;

    expect(facts(html)).toEqual([
      { name: "Marka", value: "DKNY" },
      { name: "Kolor", value: "Poseidon" },
    ]);
  });

  it("reads the product facts grid of the voyager layout", () => {
    const html = `
      <div id="productFactsDesktopExpander">
        <div class="a-section" role="list">${gridRow("Skład materiału", "94% poliester")}${gridRow("Rodzaj zamknięcia", "Haftka")}</div>
      </div>`;

    expect(facts(html)).toEqual([
      { name: "Skład materiału", value: "94% poliester" },
      { name: "Rodzaj zamknięcia", value: "Haftka" },
    ]);
  });

  it("reads the specification rows of the voyager side sheet", () => {
    const html = `<div id="voyagerNorthstarATFData_feature_div"><form>Cena z VAT</form><table>${row("Masa elementu", "272 g")}</table></div>`;

    expect(facts(html)).toEqual([{ name: "Masa elementu", value: "272 g" }]);
  });

  it("reads the product details rows without the listing rows, empty values and the price feedback form", () => {
    const html = `
      <div id="prodDetails">
        <h1>Informacje o produkcie</h1>
        <div id="productDetails_expanderTables_depthLeftSections">
          <table>${row("Numer modelu", "\u200eDB4CS013\u200f")}${row("Kolor", "")}</table>
        </div>
        <div id="productDetails_expanderTables_depthRightSections">
          <table>
            ${row("ASIN", "B005B2Z5KM")}${row("Oceny klientów", "4,8 z 5 gwiazdek")}
            ${row("Ranking najlepiej sprzedających się produktów", "<ul><li>Pozycja 54 w kategorii X</li></ul>")}
            ${row("Globalny Numer Jednostki Handlowej", "00755403811752")}
          </table>
        </div>
        <table><tr><td>Zasady dotyczące zwrotów w serwisie Amazon.pl</td></tr></table>
        <table><tr><td><div id="pricingFeedbackDiv">Czy chcesz poinformować nas o niższej cenie?</div></td></tr></table>
      </div>`;

    expect(facts(html)).toEqual([
      { name: "Numer modelu", value: "DB4CS013" },
      { name: "Globalny Numer Jednostki Handlowej", value: "00755403811752" },
    ]);
  });

  it("reads the top-level detail bullets as name and value without the listing ones", () => {
    const html = `
      <div id="detailBullets_feature_div">
        <ul>
          <li><span>Producent ‏ : ‎ Montana</span></li>
          <li><span>ASIN ‏ : ‎ B0X</span></li>
          <li><span>Opakowanie</span></li>
          <li><span>Ranking najlepiej sprzedających się produktów : Pozycja 5</span><ul><li>Pozycja 9 w Kubki</li></ul></li>
        </ul>
      </div>`;

    expect(facts(html)).toEqual([{ name: "Producent", value: "Montana" }]);
  });

  it.each(["attribute_item_details_content", "attribute_features_and_specs_content", "attribute_measurements_content", "attribute_style_content"])(
    "reads the rows of #%s",
    (id) => {
      expect(facts(`<div id="${id}"><table>${cellRow("Kolor", "czarny")}</table></div>`)).toEqual([
        { name: "Kolor", value: "czarny" },
      ]);
    }
  );

  it("reads the sections in their order and a fact repeated in nested or several sections once", () => {
    const html = `
      <div id="prodDetails"><table>${row("Numer części", "750109")}${row("Marka", "Pilz")}</table></div>
      <div id="productOverview_feature_div"><div id="poExpander"><table>${cellRow("Marka", "Pilz")}</table></div></div>`;

    expect(facts(html)).toEqual([
      { name: "Marka", value: "Pilz" },
      { name: "Numer części", value: "750109" },
    ]);
  });

  it("reads the bullets as items and the description as one text, without scripts and styles", () => {
    const html = `
      <div id="productDescription"><p>Opis <b>produktu</b></p></div>
      <div id="feature-bullets">
        <h1>Informacje o tym produkcie</h1>
        <ul><li><span>Wytrzymałe</span></li><li>Duże<script>var x = 1;</script></li></ul><style>.a{}</style>
        <a id="seeMoreDetailsLink">Zobacz więcej szczegółów dotyczących produktu</a>
      </div>`;

    expect(parser.getPage(html).texts).toEqual(["Wytrzymałe", "Duże", "Opis produktu"]);
  });

  it("skips missing and empty sections", () => {
    expect(parser.getPage('<span id="title"> X </span><div id="productDescription">  </div>')).toEqual({
      facts: [],
      texts: [],
      byline: "",
      used: false,
      detailed: false,
    });
  });

  it.each([
    ["Marka: Greensen", "Greensen"],
    ["Odwiedź sklep Amazon Basics", "Amazon Basics"],
    ["Wydanie: Niemiecki Fruity Books (Autor) Format: Miękka oprawa", ""],
  ])("reads the byline %j as the brand %j", (byline, brand) => {
    expect(parser.getPage(`<a id="bylineInfo">${byline}</a>`).byline).toBe(brand);
  });

  it.each([
    ["the only offer used", '<div id="usedOnlyBuybox"><div id="usedBuySection">Kup Przedmiot używany : 334,30 zł</div></div>', true],
    [
      "the used accordion row open",
      '<div id="buyBoxAccordion"><div id="newAccordionRow_0" class="a-box"></div><div id="usedAccordionRow" class="a-box a-accordion-active"></div></div>',
      true,
    ],
    [
      "the new accordion row open",
      '<div id="buyBoxAccordion"><div id="newAccordionRow_0" class="a-box a-accordion-active"></div><div id="usedAccordionRow" class="a-box"></div></div>',
      false,
    ],
    ["a new offer", '<div id="qualifiedBuybox">41,71 zł</div><div id="renewedSingleOfferHeader"></div>', false],
  ])("tells a used offer by %s", (_, html, used) => {
    expect(parser.getPage(html as string).used).toBe(used);
  });

  it("reads the features of a twister answer as one page", () => {
    const part = (content: Record<string, string>) => JSON.stringify({ FeatureName: "x", Value: { content } });
    const response = [
      JSON.stringify({ FeatureName: "request-id-expose", requestId: "R" }),
      part({ productOverview_feature_div: `<table>${cellRow("Marka", "Montana")}</table>` }),
      part({ voyagerNorthstarATFData_feature_div: `<table class="prodDetTable">${row("Kolor", "kawa")}</table>` }),
      part({ detailBullets_feature_div: "<ul><li>Producent ‏ : ‎ Montana</li></ul>" }),
      part({ desktop_buybox: '<div id="usedOnlyBuybox"></div>' }),
      "{broken",
    ].join("\n&&&\n");

    expect(parser.getTwisterPage(response)).toEqual({
      facts: [
        { name: "Marka", value: "Montana" },
        { name: "Kolor", value: "kawa" },
        { name: "Producent", value: "Montana" },
      ],
      texts: [],
      byline: "",
      used: true,
      detailed: true,
    });
  });

  it("gives an empty page for a twister answer without the features", () => {
    expect(parser.getTwisterPage("<html>captcha</html>")).toEqual({
      facts: [],
      texts: [],
      byline: "",
      used: false,
      detailed: false,
    });
  });

  it.each([
    [`<div id="prodDetails"><table>${row("Typ", "MLC")}</table></div>`, true],
    ['<a id="bylineInfo">Marka: Y</a><div id="feature-bullets"><li>Z</li></div>', false],
  ])("tells whether %s carries facts", (html, expected) => {
    expect(parser.hasFacts(parser.getPage(html))).toBe(expected);
  });

  it.each([
    ["productOverview_feature_div", false],
    ["productFactsDesktopExpander", false],
    ["voyagerNorthstarATFData_feature_div", true],
    ["prodDetails", true],
    ["detailBullets_feature_div", true],
    ["attribute_item_details_content", true],
    ["attribute_features_and_specs_content", true],
    ["attribute_measurements_content", true],
    ["attribute_style_content", true],
  ])("tells whether the facts of #%s make a detailed page", (id, expected) => {
    expect(parser.getPage(`<div id="${id}"><table>${row("Typ", "MLC")}</table></div>`).detailed).toBe(expected);
  });

  it("does not take a detail section with only listing rows as detailed", () => {
    expect(parser.getPage(`<div id="prodDetails"><table>${row("ASIN", "B0X")}</table></div>`).detailed).toBe(false);
  });

  it.each([
    ['<span id="productTitle">X</span>', true],
    ["<span id='title'>X</span>", true],
    ["<div>dog page</div>", false],
  ])("tells a product page %s", (html, expected) => {
    expect(parser.isProductPage(html)).toBe(expected);
  });
});
