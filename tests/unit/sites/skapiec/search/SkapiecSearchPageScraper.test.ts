import { describe, expect, it, vi } from "vitest";
import { SkapiecSearchPageScraper } from "@/sites/skapiec/search/SkapiecSearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { PageResponse } from "@/shared/on-demand/on-demand.types";
import type { MetricsService } from "@/shared/metrics/MetricsService";

const results = (count: number, products: unknown[] = []) =>
  `<script type="application/ld+json">${JSON.stringify({
    "@type": "ItemList",
    numberOfItems: count,
    itemListElement: products.map((item) => ({ item })),
  })}</script>`;

const page = (html: string, status = 200): PageResponse => ({ status, html });

const setup = (...gets: PageResponse[]) => {
  const client = { get: vi.fn(async () => gets.shift() ?? page(results(0))) };
  const metrics = { increment: vi.fn() };
  const search = new SkapiecSearchPageScraper(undefined, metrics as unknown as MetricsService);
  return { client, metrics, run: (query = "karta SD 128GB") => search.execute(query, client as unknown as OnDemandClient) };
};

describe("SkapiecSearchPageScraper", () => {
  it("gets the search page of the query", async () => {
    const offer = { "@type": "Product", name: "Lexar", offers: { lowPrice: 121, priceCurrency: "PLN" } };
    const { client, metrics, run } = setup(page(results(1, [offer])));

    expect(await run()).toEqual([{ name: "Lexar", price: 121 }]);
    expect(client.get).toHaveBeenCalledWith("https://www.skapiec.pl/szukaj?query=karta+SD+128GB", {
      referer: "https://www.skapiec.pl/",
    });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
  });

  it("returns no offers for a page without results", async () => {
    const { metrics, run } = setup(page(results(0)));

    expect(await run()).toEqual([]);
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "no_data" });
  });

  it("throws blocked for a 200 page without an item list", async () => {
    const { metrics, run } = setup(page("<html><title>Just a moment...</title></html>"));

    await expect(run()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "blocked" });
  });

  it("throws http_<status> for a non-2xx page", async () => {
    const { run } = setup(page("", 403));

    await expect(run()).rejects.toMatchObject({ status: 403 });
  });
});
