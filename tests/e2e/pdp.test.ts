import { once } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAd, buildAmazonCountry } from "@@tests/support/factories";
import { aodPage } from "@@tests/support/html";
import { Process, runtime, spawnScraper } from "@@tests/support/e2e";

const countries = [
  buildAmazonCountry({ countryId: 1, tld: "de" }),
  buildAmazonCountry({ countryId: 2, tld: "fr" }),
];
const ad = buildAd({ id: 7, asin: "B0TESTASIN" });

describe("PDP process", () => {
  let scraper: Process | undefined;

  afterEach(async (context) => {
    if (context.task.result?.state === "fail") console.log(scraper?.output());
    await scraper?.stop();
  });

  it("scrapes a batch and sends the prices to the backend", async () => {
    scraper = await spawnScraper([], ({ backend, amazon }) => {
      backend.on("GET", "scrapers/e2e/config", { concurrency: 5, rps: 0, batchSize: 10 });
      backend
        .on("GET", "amazon/countries/scraped", countries)
        .onSequence("POST", "amazon/ads/claim", [{ body: [ad] }, { body: [] }]);
      amazon.respondPerCountry({
        de: [aodPage({ price: "24,99", shipsFrom: "Amazon" })],
        fr: [aodPage({ price: "25,49", shipsFrom: "Amazon.fr" })],
      });
    });

    const sent = await scraper.backend.waitForPrices(7, 30 * 1000);

    expect(sent.body).toEqual({
      prices: [
        { countryId: 1, value: 24.99, shippedByAmazon: true },
        { countryId: 2, value: 25.49, shippedByAmazon: true },
      ],
    });
    expect(scraper.amazon.rejectedTunnels).toBe(0);
  });

  it("deletes an ad that no longer exists", async () => {
    scraper = await spawnScraper([], ({ backend, amazon }) => {
      backend
        .on("GET", "amazon/countries/scraped", countries)
        .onSequence("POST", "amazon/ads/claim", [{ body: [ad] }, { body: [] }]);
      amazon.respond(() => ({ status: 404 }));
    });

    await scraper.backend.waitForDeleted(7, 30 * 1000);
    expect(scraper.backend.findPrices(7)).toHaveLength(0);
  });

  // Windows has no SIGTERM, there node is only killed
  it.skipIf(runtime === "node" && process.platform === "win32")("sends the buffered prices on SIGTERM and exits", async () => {
    scraper = await spawnScraper([], ({ backend, amazon }) => {
      backend
        .on("GET", "amazon/countries/scraped", countries)
        .onSequence("POST", "amazon/ads/claim", [{ body: [ad] }, { body: [] }]);
      amazon.respond(() => aodPage({ price: "24,99" }));
    });
    const { amazon, backend, child, terminate } = scraper;
    await vi.waitFor(() => expect(amazon.requests).toHaveLength(2), { timeout: 30 * 1000 });
    // The pages are parsed, their prices wait for the 5 s flush
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(backend.findPrices(7)).toHaveLength(0);

    const exited = once(child, "exit");
    terminate();

    expect((await exited)[0]).toBe(0);
    expect(backend.findPrices(7)).toHaveLength(1);
  });

  it("keeps running and loads the batch again after the backend fails", async () => {
    scraper = await spawnScraper([], ({ backend, amazon }) => {
      backend
        .on("GET", "amazon/countries/scraped", countries)
        .onSequence("POST", "amazon/ads/claim", [
          { status: 500 },
          { body: [ad] },
          { body: [] },
        ]);
      amazon.respond(() => aodPage({ price: "24,99" }));
    });

    // The next attempt comes with the 5 s PDP loop
    await scraper.backend.waitForPrices(7, 30 * 1000);
    expect(scraper.child.exitCode).toBeNull();
  });
});
