import { describe, expect, it, vi } from "vitest";
import { CeneoSearchPageScraper } from "@/sites/ceneo/CeneoSearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { PageResponse } from "@/shared/on-demand/types/on-demand.types";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";

const results = '<div class="cat-prod-row" data-productid="1" data-productminprice="313.41"><strong class="cat-prod-row__name">Transcend</strong></div>';
const notFound = '<div class="not-found"></div>';
const blockPage = '<input name="__RequestVerificationToken" value="t">';
const turnstile = '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>';

const shopOffer = (shop: string, value: string, penny: string) =>
  `<li class="product-offers__list__item"><div class="product-offer__logo">${shop}</div><div class="product-offer__product__price"><span class="price"><span class="value">${value}</span><span class="penny">${penny}</span></span></div></li>`;
const logo = (name: string) => `<a class="store-logo go-to-shop" href="/Click/Offer/?e=${name}"><img alt="${name}"></a>`;

const page = (html: string, status = 200): PageResponse => ({ status, html });

const { signal } = new AbortController();

const setup = (...gets: PageResponse[]) => {
  const client = {
    get: vi.fn(async () => gets.shift() ?? page(notFound)),
    post: vi.fn(async () => page("")),
  };
  const metrics = { increment: vi.fn() };
  const search = new CeneoSearchPageScraper(undefined, new OnDemandPageReporter(metrics as unknown as MetricsService), () => "h");
  return { search, client, metrics, run: (query = "Transcend SDC500S") => search.search(query, client as unknown as OnDemandClient), getOffer: () => search.getOffer("https://www.ceneo.pl/1", client as unknown as OnDemandClient, signal) };
};

describe("CeneoSearchPageScraper", () => {
  it("gets the search page of the query", async () => {
    const { client, run } = setup(page(results));

    expect(await run()).toEqual([{ name: "Transcend", url: "https://www.ceneo.pl/1" }]);
    expect(client.get).toHaveBeenCalledWith("https://www.ceneo.pl/;szukaj-Transcend+SDC500S", {
      referer: "https://www.ceneo.pl/",
    });
  });

  it("counts a page with offers as data and a not-found page as no_data", async () => {
    const { metrics, run } = setup(page(results), page(notFound));

    await run();
    await run();

    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "no_data" });
  });

  it("unlocks with the token and fetches again", async () => {
    const { client, metrics, run } = setup(page(blockPage), page(results));

    expect(await run()).toEqual([{ name: "Transcend", url: "https://www.ceneo.pl/1" }]);
    expect(client.post).toHaveBeenCalledWith(
      "https://www.ceneo.pl/Generate/F",
      { Hash: "h", __RequestVerificationToken: "t" },
      expect.objectContaining({
        accept: "*/*",
        "x-requested-with": "XMLHttpRequest",
        origin: "https://www.ceneo.pl",
        referer: "https://www.ceneo.pl/",
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "same-origin",
      })
    );
    expect(client.get).toHaveBeenCalledTimes(2);
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "ok" });
  });

  it("throws turnstile when the block page has no token", async () => {
    const { client, metrics, run } = setup(page(turnstile));

    await expect(run()).rejects.toMatchObject({ code: "turnstile" });
    expect(client.post).not.toHaveBeenCalled();
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "turnstile" });
  });

  it("throws blocked when still blocked after unlocking", async () => {
    const { metrics, run } = setup(page(blockPage), page(blockPage));

    await expect(run()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("throws blocked when the unlock post fails", async () => {
    const { client, metrics, run } = setup(page(blockPage));
    client.post.mockResolvedValueOnce(page("", 403));

    await expect(run()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("picks the offer from the product page", async () => {
    const named = '<div class="shop-label">Firma</div><span class="displayed-shop-name">ELTRAVIO</span>';
    const amazon = shopOffer(logo("amazon.pl"), "91", ",62");
    const { client, metrics, getOffer } = setup(
      page(amazon + shopOffer(named, "80", ",00") + shopOffer(logo("allegro.pl"), "1 163", ",72")),
      page(amazon + shopOffer(named, "99", ",00")),
      page(amazon)
    );

    expect(await getOffer()).toEqual({ price: 1163.72, marketplace: "allegro", url: "https://www.ceneo.pl/1" });
    expect(await getOffer()).toEqual({ price: 99, marketplace: "other", url: "https://www.ceneo.pl/1" });
    expect(await getOffer()).toBeUndefined();
    expect(client.get).toHaveBeenCalledWith("https://www.ceneo.pl/1", { referer: "https://www.ceneo.pl/", signal });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
  });

  it("throws blocked for a product page without offers", async () => {
    const { metrics, getOffer } = setup(page(blockPage));

    await expect(getOffer()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "blocked" });
  });

  it("throws http_<status> for a non-2xx search page", async () => {
    const { run } = setup(page("", 503));

    await expect(run()).rejects.toMatchObject({ status: 503 });
  });
});
