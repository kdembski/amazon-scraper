import { describe, expect, it, vi } from "vitest";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { ComparisonSearchPageScraper } from "@/sites/shared/ComparisonSearchPageScraper";
import { ShopOfferParser } from "@/sites/shared/ShopOfferParser";

const BASE_URL = "https://comparison.example/";
const URL = `${BASE_URL}1`;

class TestPageScraper extends ComparisonSearchPageScraper {
  async search() {
    return [];
  }
}

const { signal } = new AbortController();

const setup = (html: string, status = 200) => {
  const client = { get: vi.fn(async () => ({ status, html })) };
  const metrics = { increment: vi.fn() };
  const offerParser = new ShopOfferParser({ offer: "li", shop: "b", price: "i" });
  const scraper = new TestPageScraper(BASE_URL, offerParser, new OnDemandPageReporter(metrics as unknown as MetricsService));
  return { client, metrics, getOffer: () => scraper.getOffer(URL, client as unknown as OnDemandClient, signal) };
};

describe("ComparisonSearchPageScraper", () => {
  it("picks the offer of a product page", async () => {
    const { client, metrics, getOffer } = setup("<li><b>Amazon.pl</b><i>10 zł</i></li><li><b>Allegro</b><i>12,50 zł</i></li>");

    expect(await getOffer()).toEqual({ price: 12.5, marketplace: "allegro", url: URL });
    expect(client.get).toHaveBeenCalledWith(URL, { referer: BASE_URL, signal });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
  });

  it("throws blocked for a page without offers", async () => {
    const { metrics, getOffer } = setup("");

    await expect(getOffer()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "blocked" });
  });

  it("throws the status of an error page", async () => {
    await expect(setup("", 403).getOffer()).rejects.toMatchObject({ status: 403 });
  });
});
