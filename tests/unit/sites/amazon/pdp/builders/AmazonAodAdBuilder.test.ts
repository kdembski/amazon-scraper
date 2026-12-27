import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmazonAodAdBuilder } from "@/sites/amazon/pdp/builders/AmazonAodAdBuilder";
import { captchaPage, toDocument } from "@@tests/support/html";
import type { AmazonCountryDto } from "@/sites/amazon/pdp/dtos/AmazonCountryDtos";
import type { AmazonAdDto } from "@/sites/amazon/pdp/dtos/AmazonAdDtos";

const builder = new AmazonAodAdBuilder();
const build = (body: string) => builder.build(toDocument(body));

const priceToPay = ({
  whole = "24",
  fraction = "99",
  offscreen = "",
} = {}) => `
  <span class="a-price apex-pricetopay-value">
    <span class="a-offscreen">${offscreen}</span>
    <span aria-hidden="true">
      <span class="a-price-whole">${whole}<span class="a-price-decimal">,</span></span>
      <span class="a-price-fraction">${fraction}</span>
    </span>
  </span>
`;

const shipsFrom = (right: string) => `
  <div id="aod-offer-shipsFrom">
    <div class="a-col-left"><span>Versand</span></div>
    <div class="a-col-right">${right}</div>
  </div>
`;

const aodPage = (priceBox: string, extra = "") => `
  <div id="aod-container">
    <div id="aod-pinned-offer">
      ${priceBox ? `<div id="aod-price-0">${priceBox}</div>` : ""}
      ${extra}
    </div>
  </div>
`;

describe("AmazonAodAdBuilder", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("trimHtml", () => {
    it("cuts everything from the filters on", () => {
      const html = `<div id="aod-container">${aodPage(priceToPay())}<div class="x" id="aod-filter"></div><div id="aod-offer-list"></div>`;

      const trimmed = builder.trimHtml(html);

      expect(trimmed).not.toContain("aod-filter");
      expect(trimmed).not.toContain("aod-offer-list");
      expect(builder.build(toDocument(trimmed)).price).toBe(24.99);
    });

    it("cuts the header before the pinned offer and keeps the container", () => {
      const html = `<div id="aod-container"><div id="aod-header">Header</div>${aodPage(priceToPay()).replace('<div id="aod-container">', "")}<div id="aod-filter"></div>`;

      const trimmed = builder.trimHtml(html);

      expect(trimmed).not.toContain("aod-header");
      expect(trimmed.startsWith('<div id="aod-container"><div id="aod-pinned-offer">')).toBe(true);
      expect(builder.build(toDocument(trimmed))).toMatchObject({ isValid: true, price: 24.99 });
    });

    it("cuts delivery, cart and quantity between the price box and the shipper row", () => {
      const middle = '<div id="mir-layout-DELIVERY_BLOCK">Delivery</div><div id="aod-offer-qty-component-0">Quantity</div>';
      const html = aodPage(priceToPay(), `${middle}${shipsFrom('<span class="a-size-small">Amazon.de</span>')}`);

      const trimmed = builder.trimHtml(html);

      expect(trimmed).not.toContain("Delivery");
      expect(trimmed).not.toContain("Quantity");
      expect(builder.build(toDocument(trimmed))).toEqual({ isValid: true, price: 24.99, shippedByAmazon: true });
    });

    it("keeps the middle when the shipper row is missing", () => {
      const html = aodPage(priceToPay(), '<div id="mir-layout-DELIVERY_BLOCK">Delivery</div>');

      expect(builder.trimHtml(html)).toContain("Delivery");
    });

    it("keeps an invalid page without the container invalid", () => {
      const html = `<div id="aod-pinned-offer"><div id="aod-price-0">${priceToPay()}</div></div>`;

      expect(builder.build(toDocument(builder.trimHtml(html))).isValid).toBe(false);
    });

    it("cuts from the filters on when there is no pinned offer", () => {
      expect(builder.trimHtml('<div id="aod-container"></div><div id="aod-filter"></div>')).toBe('<div id="aod-container"></div>');
    });

    it("keeps html without the filters", () => {
      expect(builder.trimHtml(captchaPage)).toBe(captchaPage);
    });
  });

  it("marks a response without the aod container as invalid", () => {
    expect(build(`<div id="something-else"></div>`)).toEqual({
      isValid: false,
    });
  });

  it("returns no price when the pinned offer has no price box", () => {
    expect(build(aodPage(""))).toEqual({ isValid: true });
  });

  it("returns no price when there is no pinned offer", () => {
    expect(build(`<div id="aod-container"></div>`)).toEqual({
      isValid: true,
    });
  });

  it("reads whole and fraction from the price to pay", () => {
    const body = aodPage(
      priceToPay({ whole: "1.299", fraction: "00" }),
      shipsFrom(`<span class="a-size-small">Amazon</span>`)
    );

    expect(build(body)).toEqual({
      isValid: true,
      price: 1299,
      shippedByAmazon: true,
    });
  });

  it("falls back to a plain .a-price container", () => {
    const body = aodPage(`
      <span class="a-price">
        <span class="a-price-whole">9,</span><span class="a-price-fraction">49</span>
      </span>
    `);
    expect(build(body).price).toBe(9.49);
  });

  it.each([
    ["12", "99", 12.99],
    ["1,299", "00", 1299],
  ])(
    "reads whole %s and fraction %s with a dot as the decimal separator",
    (whole, fraction, expected) => {
      const body = aodPage(`
        <span class="a-price">
          <span class="a-price-whole">${whole}<span class="a-price-decimal">.</span></span><span class="a-price-fraction">${fraction}</span>
        </span>
      `);
      expect(build(body).price).toBe(expected);
    }
  );

  it.each([
    ["€12.99", 12.99],
    ["€1,299.00", 1299],
    ["1.299 €", 1299],
    ["1.299,5 €", 1299.5],
  ])("reads the accessibility label %s", (label, expected) => {
    const body = aodPage(`
      ${priceToPay({ fraction: "" })}
      <span class="apex-pricetopay-accessibility-label">${label}</span>
    `);
    expect(build(body).price).toBe(expected);
  });

  it("falls back to the accessibility label when the fraction is missing", () => {
    const body = aodPage(`
      ${priceToPay({ fraction: "" })}
      <span class="apex-pricetopay-accessibility-label">19,99 €</span>
    `);
    expect(build(body).price).toBe(19.99);
  });

  it("falls back to .a-offscreen when there is no accessibility label", () => {
    const body = aodPage(priceToPay({ fraction: "", offscreen: "17,50 €" }));
    expect(build(body).price).toBe(17.5);
  });

  it("returns no price when the price box is empty", () => {
    const body = aodPage(`<span class="a-price"></span>`);
    expect(build(body).price).toBeUndefined();
  });

  it.each(["Amazon", "amazon.nl", "Amazon US", "AMAZON Global Store"])("sets shippedByAmazon for %s", (shipper) => {
    const body = aodPage(priceToPay(), shipsFrom(`<span class="a-size-small">${shipper}</span>`));
    expect(build(body).shippedByAmazon).toBe(true);
  });

  it("clears shippedByAmazon for another shipper", () => {
    const body = aodPage(priceToPay(), shipsFrom(" wunai SHOP "));
    expect(build(body).shippedByAmazon).toBe(false);
  });

  it("clears shippedByAmazon when the shipper row is missing or empty", () => {
    expect(build(aodPage(priceToPay())).shippedByAmazon).toBe(false);
    expect(build(aodPage(priceToPay(), shipsFrom("  "))).shippedByAmazon).toBe(false);
  });

  it("builds the aod ajax url with the product page as referer", () => {
    const country = { countryId: 7, tld: "com.be" } as AmazonCountryDto;
    const ad = { id: 1, asin: "B0TESTASIN" } as AmazonAdDto;

    expect(builder.buildUrl(country, ad)).toEqual({
      url: "com.be/gp/product/ajax/aodAjaxMain/?asin=B0TESTASIN&pc=dp",
      referer: "com.be/dp/B0TESTASIN",
    });
  });
});
