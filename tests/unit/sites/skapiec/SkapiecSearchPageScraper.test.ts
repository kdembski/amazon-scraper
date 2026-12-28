import { describe, expect, it, vi } from "vitest";
import { SkapiecSearchPageScraper } from "@/sites/skapiec/SkapiecSearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { PageResponse } from "@/shared/on-demand/types/on-demand.types";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";

const results = (count: number, products: unknown[] = []) =>
  `<script type="application/ld+json">${JSON.stringify({
    "@type": "ItemList",
    numberOfItems: count,
    itemListElement: products.map((item) => ({ item })),
  })}</script>`;

const shopOffer = (shop: string, price: string) =>
  `<div class="product-offer"><a class="product-offer__link" href="https://www.skapiec.pl/site/red/1/1/1?rc=1&amp;badge=1"></a><div class="product-offer__logo_and_rating__logo">${shop}</div><div><span class="product-offer__pricing-and-cta__price">${price}</span></div></div>`;

const page = (html: string, status = 200): PageResponse => ({ status, html });

const { signal } = new AbortController();

const setup = (...gets: PageResponse[]) => {
  const client = { get: vi.fn(async () => gets.shift() ?? page(results(0))) };
  const metrics = { increment: vi.fn() };
  const search = new SkapiecSearchPageScraper(undefined, new OnDemandPageReporter(metrics as unknown as MetricsService));
  return { client, metrics, run: (query = "karta SD 128GB") => search.search(query, client as unknown as OnDemandClient), getOffer: () => search.getOffer("https://www.skapiec.pl/site/cat/1/comp/1", client as unknown as OnDemandClient, signal) };
};

describe("SkapiecSearchPageScraper", () => {
  it("gets the search page of the query", async () => {
    const offer = { "@type": "Product", name: "Lexar", url: "https://www.skapiec.pl/site/cat/1/comp/1", offers: { lowPrice: 121, priceCurrency: "PLN" } };
    const { client, metrics, run } = setup(page(results(1, [offer])));

    expect(await run()).toEqual([{ name: "Lexar", url: "https://www.skapiec.pl/site/cat/1/comp/1" }]);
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

  it("picks the offer from the product page", async () => {
    const amazon = shopOffer('<img alt="Amazon.pl">', "456<!-- -->,72 zł");
    const { client, getOffer } = setup(
      page(amazon + shopOffer("aspekto.pl", "149,90 zł") + shopOffer('<img alt="Allegro">', "1 039,10 zł")),
      page(amazon + shopOffer("aspekto.pl", "499,90 zł")),
      page(amazon)
    );

    expect(await getOffer()).toEqual({ price: 1039.1, marketplace: "allegro", url: "https://www.skapiec.pl/site/cat/1/comp/1" });
    expect(await getOffer()).toEqual({ price: 499.9, marketplace: "other", url: "https://www.skapiec.pl/site/cat/1/comp/1" });
    expect(await getOffer()).toBeUndefined();
    expect(client.get).toHaveBeenCalledWith("https://www.skapiec.pl/site/cat/1/comp/1", { referer: "https://www.skapiec.pl/", signal });
  });

  it("throws blocked for a product page without offers", async () => {
    await expect(setup(page("<html></html>")).getOffer()).rejects.toMatchObject({ code: "blocked" });
  });

  it("throws http_<status> for a non-2xx page", async () => {
    const { run } = setup(page("", 403));

    await expect(run()).rejects.toMatchObject({ status: 403 });
  });
});
