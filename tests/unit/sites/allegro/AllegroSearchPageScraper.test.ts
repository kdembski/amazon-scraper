import { describe, expect, it, vi } from "vitest";
import { AllegroSearchPageScraper } from "@/sites/allegro/AllegroSearchPageScraper";
import type { AllegroBrowser } from "@/sites/allegro/AllegroBrowser";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";

const box = (value: unknown) => `<script type="application/json" data-serialize-box-id="x">${JSON.stringify(value)}</script>`;
const offer = { offerId: "7", title: { text: "Bosch GSB 600" }, price: { mainPrice: { amount: "245.13", currency: "PLN" } } };

const client = { signal: new AbortController().signal } as OnDemandClient;

const setup = (page: string | Error) => {
  const browser = { getPage: vi.fn(async () => (page instanceof Error ? Promise.reject(page) : page)) };
  const metrics = { increment: vi.fn() };
  const scraper = new AllegroSearchPageScraper(browser as unknown as AllegroBrowser, undefined, new OnDemandPageReporter(metrics as unknown as MetricsService));
  return { browser, metrics, scraper };
};

describe("AllegroSearchPageScraper", () => {
  it("reads the listing of the query from the browser", async () => {
    const { browser, metrics, scraper } = setup(box([offer]));

    expect(await scraper.search("bosch wiertarka", client)).toEqual([
      {
        name: "Bosch GSB 600",
        url: "https://allegro.pl/oferta/7",
        offer: { price: 245.13, marketplace: "allegro", url: "https://allegro.pl/oferta/7" },
      },
    ]);
    expect(browser.getPage).toHaveBeenCalledWith("https://allegro.pl/listing?string=bosch+wiertarka&stan=nowe", client.signal);
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
  });

  it("returns no products for a listing without offers", async () => {
    const { metrics, scraper } = setup(box({ empty: true }));

    expect(await scraper.search("xyz", client)).toEqual([]);
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "no_data" });
  });

  it("throws blocked for a page that is not a listing", async () => {
    const { metrics, scraper } = setup("<html><title>allegro.pl</title></html>");

    await expect(scraper.search("xyz", client)).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "blocked" });
  });

  it("counts and rethrows a captcha from the browser", async () => {
    const { metrics, scraper } = setup(new OnDemandError("captcha"));

    await expect(scraper.search("xyz", client)).rejects.toMatchObject({ code: "captcha" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "captcha" });
  });

  it("rethrows other browser errors without counting", async () => {
    const { metrics, scraper } = setup(new Error("Target closed"));

    await expect(scraper.search("xyz", client)).rejects.toThrow("Target closed");
    expect(metrics.increment).not.toHaveBeenCalled();
  });

  it("fetches no product page", async () => {
    const { browser, scraper } = setup(box([offer]));

    expect(await scraper.getOffer()).toBeUndefined();
    expect(browser.getPage).not.toHaveBeenCalled();
  });
});
