import { describe, expect, it, vi } from "vitest";
import { SkapiecSearch } from "@/sites/skapiec/SkapiecSearch";
import type { ProxySession } from "@/shared/on-demand/ProxySession";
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
  const session = { get: vi.fn(async () => gets.shift() ?? page(results(0))) };
  const metrics = { increment: vi.fn() };
  const search = new SkapiecSearch(undefined, metrics as unknown as MetricsService);
  return { session, metrics, run: (query = "karta SD 128GB") => search.search(query, session as unknown as ProxySession) };
};

describe("SkapiecSearch", () => {
  it("gets the search page of the query", async () => {
    const offer = { "@type": "Product", name: "Lexar", offers: { lowPrice: 121, priceCurrency: "PLN" } };
    const { session, metrics, run } = setup(page(results(1, [offer])));

    expect(await run()).toEqual([{ name: "Lexar", price: 121 }]);
    expect(session.get).toHaveBeenCalledWith("https://www.skapiec.pl/szukaj?query=karta+SD+128GB", {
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
