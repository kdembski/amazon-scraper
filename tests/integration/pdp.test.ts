import _ from "lodash";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_FAILED_ATTEMPTS } from "@/shared/utils/RetryBackoff";
import { NOT_FOUND_TO_DELETE } from "@/marketplaces/amazon/pdp/AmazonCountryPrice";
import { AmazonPdpScraper } from "@/marketplaces/amazon/pdp/AmazonPdpScraper";
import { cronJobs } from "@@tests/support/cron";
import { buildAd, buildAmazonCountry, buildRoute } from "@@tests/support/factories";
import { aodPage, awdPage, captchaPage, twisterBuybox, twisterResponse } from "@@tests/support/html";
import {
  bootScraper,
  sleep,
  startWorld,
  stopWorld,
  World,
} from "@@tests/support/integration";

const countries = [
  buildAmazonCountry({ countryId: 1, tld: "de" }),
  buildAmazonCountry({ countryId: 2, tld: "fr" }),
  buildAmazonCountry({ countryId: 3, tld: "it" }),
];
const ad = buildAd({ id: 7, asin: "B0TESTASIN" });
const sixCountries = ["de", "fr", "it", "es", "nl", "se"].map((code, i) =>
  buildAmazonCountry({ countryId: i + 1, tld: code })
);

const offers = {
  de: [aodPage({ price: "24,99", shipsFrom: "Amazon" })],
  fr: [aodPage({ price: "25,49", shipsFrom: "Amazon.fr" })],
  it: [aodPage({ price: "26,00", shipsFrom: "Some Seller" })],
};

const price = (countryId: number, value: number, shipper: string) => ({
  adId: ad.id,
  countryId,
  value,
  shippedByAmazon: shipper === "Amazon",
});

describe("PDP", () => {
  let world: World;

  beforeEach(async () => {
    world = await startWorld();
    world.backend
      .on("GET", "amazon/countries/scrap", countries)
      .onSequence("GET", "amazon/ads/scrap", [{ body: [ad] }, { body: [] }]);
  });

  afterEach(() => stopWorld(world));

  const scrape = async (args: string[] = []) => {
    const booted = await bootScraper(args);
    booted.scraper.execute();
    return booted;
  };

  it("sends the price from every country to the backend", async () => {
    world.amazon.respondPerCountry(offers);
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.headers.authorization).toBe("Bearer it-token");
    expect(world.backend.find("GET", "amazon/ads/scrap")[0].query.get("batchSize")).toBe("10");
    expect(sent.body).toEqual({
      prices: [
        price(1, 24.99, "Amazon"),
        price(2, 25.49, "Amazon"),
        price(3, 26, "Some Seller"),
      ],
    });
  });

  it("requests the offers fragment through the proxy", async () => {
    world.amazon.respondPerCountry(offers);
    scrape();
    await world.backend.waitForPrices(7);

    const { requests, rejectedTunnels } = world.amazon;
    expect(rejectedTunnels).toBe(0);
    expect(requests.map((request) => request.url).sort()).toEqual([
      "de/gp/product/ajax/aodAjaxMain/?asin=B0TESTASIN&pc=dp",
      "fr/gp/product/ajax/aodAjaxMain/?asin=B0TESTASIN&pc=dp",
      "it/gp/product/ajax/aodAjaxMain/?asin=B0TESTASIN&pc=dp",
    ]);

    const de = world.amazon.requestsTo("de")[0];
    expect(de.headers.referer).toBe("https://www.amazon.de/dp/B0TESTASIN");
    expect(de.headers["user-agent"]).toMatch(/Mozilla/);
  });


  it("scrapes twister countries and leaves out one with a 404", async () => {
    world.backend.on("GET", "amazon/countries/scrap", [
      buildAmazonCountry({ countryId: 1, tld: "de", pdpSource: "twister" }),
      buildAmazonCountry({ countryId: 2, tld: "fr", pdpSource: "twister" }),
      buildAmazonCountry({ countryId: 3, tld: "it" }),
    ]);
    const twister = twisterResponse(twisterBuybox({ price: "24,99", soldBy: "Amazon" }));
    world.amazon.respond(({ country, url }) => {
      const isTwister = url.includes("gp/twister/ajaxv2");
      if (country === "de" && isTwister) return twister + "x".repeat(200_000);
      if (country === "fr" && isTwister) return { status: 404 };
      return offers[country as keyof typeof offers][0];
    });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.body).toEqual({
      prices: [
        price(1, 24.99, "Amazon"),
        price(3, 26, "Some Seller"),
      ],
    });
    expect(world.backend.findDeleted(7)).toHaveLength(0);
    expect(world.amazon.requestsTo("fr").map((request) => request.url)).toEqual([
      "fr/gp/twister/ajaxv2?asinList=B0TESTASIN&id=B0TESTASIN&parentAsin=B0TESTASIN&mType=full&json=1&isUDPFlag=1&dpxAjaxFlag=1&isFlushing=2&psc=1",
    ]);
    expect(world.amazon.requestsTo("de")[0].headers.referer).toBe(
      "https://www.amazon.de/dp/B0TESTASIN"
    );
  });

  it("skips the routes the backend remembers the ASIN missing in", async () => {
    world.backend.onSequence("GET", "amazon/ads/scrap", [
      { body: [{ ...ad, skipRouteIds: [2] }] },
      { body: [] },
    ]);
    world.amazon.respondPerCountry(offers);
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.body).toEqual({
      prices: [price(1, 24.99, "Amazon"), price(3, 26, "Some Seller")],
    });
    expect(world.amazon.requestsTo("fr")).toHaveLength(0);
  });

  it("reports the routes with a final 404 as missing", async () => {
    world.backend.on("GET", "amazon/countries/scrap", [
      buildAmazonCountry({ countryId: 1, tld: "de" }),
      buildAmazonCountry({ countryId: 2, tld: "fr", active: false }),
      buildAmazonCountry({ countryId: 3, tld: "it", pdpSource: "twister" }),
    ]);
    world.amazon.respond(({ country }) =>
      country === "de" ? offers.de[0] : { status: 404 }
    );
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.body).toEqual({ prices: [price(1, 24.99, "Amazon")] });
    expect(world.backend.findMissingRouteIds(7)).toEqual([2, 3]);
  });

  it("falls back to the gp/aw/d route after a 404 on the twister route", async () => {
    world.backend.on("GET", "amazon/countries/scrap", [
      buildAmazonCountry({ countryId: 1, tld: "de" }),
      buildAmazonCountry({
        countryId: 2,
        tld: "fr",
        routes: [
          buildRoute({ id: 20, priority: 1, pdpSource: "twister" }),
          buildRoute({ id: 21, priority: 0, pdpSource: "awd" }),
        ],
      }),
      buildAmazonCountry({ countryId: 3, tld: "it" }),
    ]);
    world.amazon.respond(({ country, url }) => {
      if (country !== "fr") return offers[country as keyof typeof offers][0];
      if (url.includes("gp/twister/ajaxv2")) return { status: 404 };
      return awdPage(twisterBuybox({ price: "25,49", soldBy: "Amazon.fr" }));
    });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.body.prices[1]).toEqual(price(2, 25.49, "Amazon"));
    expect(world.amazon.requestsTo("fr").map((request) => request.url)[1]).toBe(
      "fr/gp/aw/d/B0TESTASIN?th=1&psc=1"
    );
    expect(world.amazon.requestsTo("fr")[1].headers.referer).toBe("https://www.amazon.fr/");
    expect(world.backend.findMissingRouteIds(7)).toEqual([20]);
  });

  it("falls back to the twister route after the final 404 on the AOD route", async () => {
    world.backend.on("GET", "amazon/countries/scrap", [
      buildAmazonCountry({ countryId: 1, tld: "de" }),
      buildAmazonCountry({
        countryId: 2,
        tld: "fr",
        routes: [
          buildRoute({ id: 20, priority: 1, pdpSource: "aod" }),
          buildRoute({ id: 21, priority: 0, pdpSource: "twister" }),
        ],
      }),
      buildAmazonCountry({ countryId: 3, tld: "it" }),
    ]);
    const twister = twisterResponse(twisterBuybox({ price: "25,49", soldBy: "Amazon.fr" }));
    world.amazon.respond(({ country, url }) => {
      if (country !== "fr") return offers[country as keyof typeof offers][0];
      if (url.includes("aodAjaxMain")) return { status: 404 };
      return twister;
    });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.body.prices[1]).toEqual(price(2, 25.49, "Amazon"));
    const urls = world.amazon.requestsTo("fr").map((request) => request.url);
    expect(urls.filter((url) => url.includes("aodAjaxMain"))).toHaveLength(NOT_FOUND_TO_DELETE);
    expect(urls.at(-1)).toContain("gp/twister/ajaxv2");
    expect(world.backend.findMissingRouteIds(7)).toEqual([20]);
  });

  it("sends the prices again with the same idempotency key after the backend fails", async () => {
    world.backend.onSequence("POST", "amazon/ads/batch", [{ status: 503 }, { status: 200 }]);
    world.amazon.respondPerCountry(offers);
    scrape();

    await expect.poll(() => world.backend.find("POST", "amazon/ads/batch").length, { timeout: 10_000 }).toBe(2);

    const [first, retry] = world.backend.find("POST", "amazon/ads/batch");
    expect(retry.body).toEqual(first.body);
    expect(retry.headers["idempotency-key"]).toBe(first.headers["idempotency-key"]);
  });

  it("does not send the prices again after a 4xx from the backend", async () => {
    world.backend.on("POST", "amazon/ads/batch", () => ({ status: 422 }));
    world.amazon.respondPerCountry(offers);
    vi.spyOn(console, "error").mockImplementation(() => {});
    scrape();

    await world.backend.waitForPrices(7);
    await sleep(1500);

    expect(world.backend.find("POST", "amazon/ads/batch")).toHaveLength(1);
  });

  it("leaves out a country without an offer", async () => {
    world.amazon.respondPerCountry({ ...offers, it: [aodPage()] });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.body.prices.map((p: any) => p.countryId)).toEqual([1, 2]);
  });

  it("retries a country after a captcha, a bot page, a dropped connection and a server error", async () => {
    world.amazon.respondPerCountry({
      ...offers,
      de: [
        captchaPage,
        "<div id='bot-check'></div>",
        { destroy: true },
        { status: 503 },
        ...offers.de,
      ],
    });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(world.amazon.requestsTo("de")).toHaveLength(5);
    expect(sent.body.prices[0]).toEqual(price(1, 24.99, "Amazon"));
  });

  it("gives up on a country after the attempt limit", async () => {
    world.amazon.respondPerCountry({ ...offers, de: [{ status: 503 }] });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(world.amazon.requestsTo("de")).toHaveLength(MAX_FAILED_ATTEMPTS);
    expect(sent.body.prices.map((p: any) => p.countryId)).toEqual([2, 3]);
  });

  it("leaves out a country where the product does not exist", async () => {
    world.backend.on("GET", "amazon/countries/scrap", [
      ...countries,
      buildAmazonCountry({ countryId: 4, tld: "es" }),
    ]);
    world.amazon.respondPerCountry({
      ...offers,
      es: [aodPage({ price: "27,00" })],
      it: [{ status: 404 }],
    });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(world.amazon.requestsTo("it")).toHaveLength(NOT_FOUND_TO_DELETE);
    expect(sent.body.prices.map((p: any) => p.countryId)).toEqual([1, 2, 4]);
  });

  it("keeps the price of a country whose 404 was not repeated", async () => {
    world.amazon.respondPerCountry({ ...offers, it: [{ status: 404 }, offers.it[0]] });
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(world.amazon.requestsTo("it")).toHaveLength(2);
    expect(sent.body.prices.map((p: any) => p.countryId)).toEqual([1, 2, 3]);
  });

  it("deletes the ad when every active country is gone", async () => {
    world.backend.on("GET", "amazon/countries/scrap", [
      buildAmazonCountry({ countryId: 1, tld: "de" }),
      buildAmazonCountry({ countryId: 2, tld: "fr", active: false }),
    ]);
    world.amazon.respondPerCountry({ de: [{ status: 404 }], fr: offers.fr });
    scrape();

    await world.backend.waitForDeleted(7);
    await sleep(200);

    expect(world.amazon.requestsTo("de")).toHaveLength(NOT_FOUND_TO_DELETE);
    expect(world.backend.findPrices(7)).toHaveLength(0);
  });

  it("loads the next batch on a later tick", async () => {
    const next = buildAd({ id: 8, asin: "B0NEXTASIN" });
    world.backend.onSequence("GET", "amazon/ads/scrap", [
      { body: [ad] },
      { body: [next] },
      { body: [] },
    ]);
    world.amazon.respond(({ url }) =>
      aodPage({ price: url.includes("B0NEXTASIN") ? "9,99" : "24,99" })
    );
    scrape();
    await world.backend.waitForPrices(7);

    vi.advanceTimersByTime(5 * 1000);
    const sent = await world.backend.waitForPrices(8);

    expect(sent.body.prices.map((p: any) => p.value)).toEqual([9.99, 9.99, 9.99]);
    expect(world.backend.find("GET", "amazon/countries/scrap")).toHaveLength(1);
  });

  it("loads the batch again after the backend fails", async () => {
    world.backend.onSequence("GET", "amazon/ads/scrap", [
      { status: 500 },
      { body: [ad] },
      { body: [] },
    ]);
    world.amazon.respondPerCountry(offers);
    const scraper = (await bootScraper()).scraper as AmazonPdpScraper;

    await scraper.scrape();
    await scraper.scrape();

    await world.backend.waitForPrices(7);
  });

  it("keeps at most concurrency requests in flight", async () => {
    world.backend.on("GET", "scrapers/it/config", { concurrency: 2, rps: 0, batchSize: 10 });
    world.backend.on("GET", "amazon/countries/scrap", sixCountries);
    world.amazon.respond(() => ({ body: aodPage({ price: "1,00" }), delay: 100 }));
    scrape();

    const sent = await world.backend.waitForPrices(7);

    expect(sent.body.prices).toHaveLength(5);
    expect(world.amazon.maxInFlight).toBe(2);
  });

  it("sends the prices once 5 countries have one and drops the queued requests", async () => {
    world.backend.on("GET", "scrapers/it/config", { concurrency: 1, rps: 0, batchSize: 10 });
    world.backend.on("GET", "amazon/countries/scrap", sixCountries);
    world.amazon.respond(() => aodPage({ price: "1,00" }));
    scrape();

    const sent = await world.backend.waitForPrices(7);
    await sleep(100);

    expect(sent.body.prices.map((price: { countryId: number }) => price.countryId)).toEqual([1, 2, 3, 4, 5]);
    expect(world.amazon.requests).toHaveLength(5);
  });

  it("asks lower priority countries only for the prices still missing", async () => {
    world.backend.on("GET", "scrapers/it/config", { concurrency: 1, rps: 0, batchSize: 10 });
    world.backend.on(
      "GET",
      "amazon/countries/scrap",
      sixCountries.map((country, i) => ({
        ...country,
        routes: country.routes.map((route) => ({ ...route, priority: i < 3 ? 0 : 1 })),
      }))
    );
    world.amazon.respondPerCountry({
      de: [aodPage({ price: "1,00" })],
      fr: [aodPage({ price: "2,00" })],
      it: [aodPage({ price: "3,00" })],
      es: [aodPage({ price: "4,00" })],
      nl: [aodPage({ price: "5,00" })],
      se: [aodPage({ price: "6,00" })],
    });
    scrape();

    const sent = await world.backend.waitForPrices(7);
    await sleep(100);

    expect(sent.body.prices.map((price: { countryId: number }) => price.countryId)).toEqual([1, 2, 4, 5, 6]);
    expect(world.amazon.requests.map((request) => request.country)).toEqual(["es", "nl", "se", "de", "fr"]);
  });

  it("starts at most rps requests per second", async () => {
    world.backend.on("GET", "scrapers/it/config", { concurrency: 10, rps: 2, batchSize: 10 });
    world.backend.on("GET", "amazon/countries/scrap", sixCountries);
    world.amazon.respond(() => aodPage());
    scrape();

    await world.backend.waitForPrices(7);

    // A full bucket of 2, then 2 more every second
    const times = world.amazon.requests.map((request) => request.at);
    expect(Math.max(...times) - Math.min(...times)).toBeGreaterThan(1500);
  });

  it("applies a concurrency change from the backend on the next refresh", async () => {
    world.amazon.respondPerCountry(offers);
    const { queue } = await scrape();
    expect(queue.concurrency).toBe(10);

    world.backend.on("GET", "scrapers/it/config", { concurrency: 2, rps: 0, batchSize: 10 });
    await Promise.all(
      cronJobs
        .filter((job) => job.cronTime === "0 * * * * *")
        .map((job) => job.onTick())
    );

    expect(queue.concurrency).toBe(2);
    await world.backend.waitForPrices(7);
  });

  it("reports metrics every minute", async () => {
    world.amazon.respondPerCountry(offers);
    scrape();
    await world.backend.waitForPrices(7);

    cronJobs
      .filter((job) => job.cronTime === "0 * * * * *")
      .forEach((job) => job.onTick());

    const post = await world.backend.waitFor("POST", "scrapers/it/metrics");
    const { metrics, ...rest } = post.body;
    expect(rest).toMatchObject({ marketplace: "amazon", flow: "pdp" });
    const value = (metric: string, country?: string, outcome?: string) =>
      metrics.find(
        (m: any) =>
          m.metric === metric && m.country === country && m.outcome === outcome
      )?.value;
    const sum = (metric: string, country: string) =>
      _.sumBy(metrics, (m: any) =>
        m.metric === metric && m.country === country ? m.value : 0
      );
    ["de", "fr", "it"].forEach((country) => {
      expect(value("requests", country, "ok")).toBe(1);
      expect(value("requests_proxy", country, "ok")).toBe(1);
      expect(value("responses", country, "data")).toBe(1);
      expect(value("items", country, "data")).toBe(1);
      expect(value("connections", country, "proxy")).toBeGreaterThanOrEqual(1);
      expect(sum("bytes_in", country)).toBeGreaterThan(0);
      expect(sum("bytes_out", country)).toBeGreaterThan(0);
    });
    expect(value("batch_load", undefined, "ok")).toBeGreaterThanOrEqual(1);
    expect(value("ads", undefined, "prices")).toBe(1);
    expect(value("ad_duration_ms")).toBeGreaterThanOrEqual(0);
    expect(value("ads_in_flight")).toBe(0);
    expect(value("backend_buffer")).toBe(0);
  });
});
