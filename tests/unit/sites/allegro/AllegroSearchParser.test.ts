import _ from "lodash";
import { describe, expect, it } from "vitest";
import { AllegroSearchParser } from "@/sites/allegro/AllegroSearchParser";

const box = (value: unknown) =>
  `<script type="application/json" data-serialize-box-id="x">${typeof value === "string" ? value : JSON.stringify(value)}</script>`;

const offer = (offerId: string, text: string, amount: string, isSponsored = false) => ({
  offerId,
  isSponsored,
  title: { text },
  price: { mainPrice: { amount, currency: "PLN" } },
  url: `https://allegro.pl/events/clicks?redirect=https%3A%2F%2Fallegro.pl%2Foferta%2F${offerId}`,
});

describe("AllegroSearchParser", () => {
  const parser = new AllegroSearchParser();

  it("reads offers nested anywhere in serialize boxes", () => {
    const html = box({ a: { items: [offer("1", "Bosch GSB 600", "245.13")] } });

    expect(parser.getProducts(html)).toEqual([
      {
        name: "Bosch GSB 600",
        url: "https://allegro.pl/oferta/1",
        offer: { price: 245.13, marketplace: "allegro", url: "https://allegro.pl/oferta/1" },
      },
    ]);
  });

  it("reads the main thumbnail of an offer in size s360", () => {
    const html = box([
      { ...offer("1", "A", "10.00"), mainThumbnail: "https://a.allegroimg.com/original/11bdc6/6b10/A" },
      { ...offer("2", "B", "10.00"), mainThumbnail: "https://a.allegroimg.com/s128/11bdc6/6b10/B" },
    ]);

    expect(parser.getProducts(html).map(({ image }) => image)).toEqual([
      "https://a.allegroimg.com/s360/11bdc6/6b10/A",
      "https://a.allegroimg.com/s360/11bdc6/6b10/B",
    ]);
  });

  it("reads two additional photos, rating, popularity, offer count and parameters", () => {
    const photo = (id: string) => ({ small: `https://a.allegroimg.com/s64/${id}/A`, medium: `https://a.allegroimg.com/s360/${id}/A` });
    const html = box([
      {
        ...offer("1", "A", "10.00"),
        photos: [photo("p0"), photo("p1"), photo("p2"), photo("p3")],
        productReview: { rating: { average: "4.50", count: 14 } },
        productPopularity: { label: "62 osoby kupiły ostatnio" },
        productOffersCount: 3,
        parameters: [
          { name: "Płeć", values: ["chłopcy", "dziewczynki"], highlight: false },
          { name: "Długość", values: ["45 cm"], highlight: false },
        ],
      },
    ]);

    expect(_.omit(parser.getProducts(html)[0], "offer")).toEqual({
      name: "A",
      url: "https://allegro.pl/oferta/1",
      additionalImages: ["https://a.allegroimg.com/s360/p1/A", "https://a.allegroimg.com/s360/p2/A"],
      rating: { average: 4.5, count: 14 },
      recentlyBought: 62,
      offerCount: 3,
      parameters: [
        { name: "Płeć", values: ["chłopcy", "dziewczynki"] },
        { name: "Długość", values: ["45 cm"] },
      ],
    });
  });

  it("leaves out a single photo, an empty rating and empty parameters", () => {
    const html = box([
      {
        ...offer("1", "A", "10.00"),
        photos: [{ medium: "https://a.allegroimg.com/s360/p0/A" }],
        productReview: { rating: { average: "0", count: 0 } },
        productOffersCount: 0,
        parameters: [],
      },
    ]);

    expect(Object.keys(parser.getProducts(html)[0])).toEqual(["name", "url", "offer"]);
  });

  it("skips sponsored offers and lists an offerId once", () => {
    const html =
      box([offer("1", "A", "10.00", true), offer("3", "C", "5.00", true)]) +
      box([offer("1", "A", "10.00")]) +
      box([offer("2", "B", "20.00"), offer("2", "B", "20.00")]);

    expect(parser.getProducts(html).map(({ url }) => url)).toEqual([
      "https://allegro.pl/oferta/1",
      "https://allegro.pl/oferta/2",
    ]);
  });

  it("skips offers in another currency or without a numeric amount", () => {
    const euro = { ...offer("1", "A", "10.00"), price: { mainPrice: { amount: "10.00", currency: "EUR" } } };

    expect(parser.getProducts(box([euro, offer("2", "B", "abc")]))).toEqual([]);
  });

  it("returns no products when Allegro shows only similar offers", () => {
    const html = `<h4 class="mp4t_0">Znaleźliśmy podobne oferty</h4>${box([offer("1", "A", "10.00")])}`;

    expect(parser.getProducts(html)).toEqual([]);
  });

  it("ignores a box that is not JSON", () => {
    expect(parser.getProducts(box("{"))).toEqual([]);
  });

  it("recognises the slider captcha", () => {
    const html = `<iframe src="https://geo.captcha-delivery.com/captcha/?x" title="DataDome CAPTCHA"></iframe>`;

    expect(parser.isCaptcha(html)).toBe(true);
    expect(parser.isDeviceCheck(html)).toBe(false);
  });

  it("recognises the device check without slider", () => {
    const html = `<script>var dd={'rt':'i','host':'geo.captcha-delivery.com'}</script>`;

    expect(parser.isDeviceCheck(html)).toBe(true);
    expect(parser.isCaptcha(html)).toBe(false);
  });

  it("treats a page with serialize boxes and no offers as a listing", () => {
    expect(parser.isListing(box({ empty: true }))).toBe(true);
    expect(parser.isListing("<html><title>allegro.pl</title></html>")).toBe(false);
  });
});
