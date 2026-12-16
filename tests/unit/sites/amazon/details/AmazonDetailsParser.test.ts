import { describe, expect, it } from "vitest";
import { AmazonDetailsParser, MAX_DETAILS_LENGTH } from "@/sites/amazon/details/AmazonDetailsParser";

describe("AmazonDetailsParser", () => {
  const parser = new AmazonDetailsParser();

  it("reads the sections as labelled lines in the server's order", () => {
    const html = `
      <div id="feature-bullets"><ul><li>A</li><li>B<script>var x = 1;</script></li></ul><style>.a{}</style></div>
      <span id="productTitle">  Kapsułki  </span>
      <a id="bylineInfo">Marka: Greensen</a>`;

    expect(parser.getDetails(html)).toBe("Tytuł: Kapsułki\nMarka: Greensen\nCechy: A; B");
  });

  it("reads table rows as name: value and drops direction marks", () => {
    const html = `<table id="productDetails_techSpec_section_1"></table><div id="prodDetails"><table><tr><th>Marka</th><td>\u200eGreensen\u200f</td></tr></table></div>`;

    expect(parser.getDetails(html)).toBe("Szczegóły: Marka: Greensen");
  });

  it("keeps only the facts of the product details, without the listing rows and the price feedback form", () => {
    const row = (name: string, value: string) => `<tr><th class="prodDetSectionEntry">${name}</th><td>${value}</td></tr>`;
    const html = `
      <div id="prodDetails">
        <h1>Informacje o produkcie</h1>
        <a class="a-expander-header">Szczegóły produktu</a>
        <table class="prodDetTable">
          ${row("Marka", "AVERY")}${row("Masa elementu", "440 g")}
          ${row("Ranking najlepiej sprzedających się produktów", "<ul><li>Pozycja 54 w kategorii X</li></ul>")}
          ${row("ASIN", "B01FIYTOPY")}${row("Oceny klientów", "4,8 z 5 gwiazdek")}
        </table>
        <h3>Gwarancja, zwroty i pomoc techniczna</h3>
        <table><tr><td>Zasady dotyczące zwrotów w serwisie Amazon.pl</td></tr></table>
        <h3>Opinia</h3>
        <table><tr><td><div id="pricingFeedbackDiv">Czy chcesz poinformować nas o niższej cenie? 01 02 03</div></td></tr></table>
        <table class="prodDetTable">${row("Rozmiar papieru", "Tabloid")}${row("Kolor", "")}</table>
      </div>`;

    expect(parser.getDetails(html)).toBe("Szczegóły: Marka: AVERY; Masa elementu: 440 g; Rozmiar papieru: Tabloid");
  });

  it("reads the overview rows without the expander link", () => {
    const html = `
      <div id="productOverview_feature_div">
        <table>
          <tr><td><span>Kolor</span></td><td><span>różnorodne kolory</span></td></tr>
          <tr><td><span>Materiał</span></td><td><span>Papier</span></td></tr>
        </table>
        <a>Pokaż więcej</a>
      </div>`;

    expect(parser.getDetails(html)).toBe("Przegląd: Kolor: różnorodne kolory; Materiał: Papier");
  });

  it("reads the bullets without the heading and the see more link", () => {
    const html = `
      <div id="feature-bullets">
        <h1>Informacje o tym produkcie</h1>
        <ul><li><span>Wytrzymałe</span></li><li><span>Duże zakładki</span></li></ul>
        <div class="aok-hidden"><a id="seeMoreDetailsLink">Zobacz więcej szczegółów dotyczących produktu</a></div>
      </div>`;

    expect(parser.getDetails(html)).toBe("Cechy: Wytrzymałe; Duże zakładki");
  });

  it("reads the top-level detail bullets as name: value without the listing ones", () => {
    const html = `
      <div id="detailBullets_feature_div">
        <ul>
          <li><span>Producent ‏ : ‎ Montana</span></li>
          <li><span>ASIN ‏ : ‎ B0X</span></li>
          <li><span>Ranking najlepiej sprzedających się produktów : Pozycja 5</span><ul><li>Pozycja 9 w Kubki</li></ul></li>
        </ul>
      </div>`;

    expect(parser.getDetails(html)).toBe("Szczegóły: Producent: Montana");
  });

  it("reads a facts section without rows or items as text", () => {
    expect(parser.getDetails('<div id="attribute_style_content"><span>Kolor</span> <span>czarny</span></div>')).toBe(
      "Styl: Kolor czarny"
    );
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

  it("reads the product facts of the voyager layout", () => {
    const html = `<div id="productFactsDesktopExpander"><span>Rodzaj zamknięcia</span><span>Zamek</span></div>`;

    expect(parser.getDetails(html)).toBe("Przegląd: Rodzaj zamknięcia Zamek");
  });

  it("reads the facts, the specification rows and the detail bullets of a twister answer", () => {
    const part = (content: Record<string, string>) => JSON.stringify({ FeatureName: "x", Value: { content } });
    const row = (name: string, value: string) =>
      `<tr><th class="a-color-secondary prodDetSectionEntry"> ${name} </th><td> ${value} </td></tr>`;
    const response = [
      JSON.stringify({ FeatureName: "request-id-expose", requestId: "R" }),
      part({ productFactsDesktop_feature_div: '<div id="productFactsDesktopExpander">Rodzaj zamknięcia Zamek</div>' }),
      part({
        voyagerNorthstarATFData_feature_div: `<form>Cena z VAT</form><table class="prodDetTable">${row("Kolor", "kawa")}${row("Wzór", "Jednolity")}</table><table>${row("Kolor", "kawa")}<tr><th class="prodDetSectionEntry">Pusty</th></tr></table>`,
      }),
      part({ detailBullets_feature_div: '<div id="detailBullets_feature_div">Producent ‏ : ‎ Montana</div>' }),
      "{broken",
    ].join("\n&&&\n");

    expect(parser.getTwisterDetails(response)).toBe(
      "Przegląd: Rodzaj zamknięcia Zamek\nSpecyfikacja: Kolor: kawa; Wzór: Jednolity\nSzczegóły: Producent : Montana"
    );
  });

  it("gives empty details for a twister answer without the features", () => {
    expect(parser.getTwisterDetails("<html>captcha</html>")).toBe("");
  });

  it.each([
    ["Tytuł: X\nMarka: Y\nCechy: Z", false],
    ["", false],
    ["Tytuł: X\nSzczegóły: Y", true],
    ["Specyfikacja: Kolor: kawa", true],
  ])("tells whether %j carries facts", (details, expected) => {
    expect(parser.hasFacts(details)).toBe(expected);
  });

  it.each([
    ['<span id="productTitle">X</span>', true],
    ["<span id='title'>X</span>", true],
    ["<div>dog page</div>", false],
  ])("tells a product page %s", (html, expected) => {
    expect(parser.isProductPage(html)).toBe(expected);
  });
});
