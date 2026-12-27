import { existsSync } from "fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SearchOutputDto } from "@/shared/on-demand/dtos/SearchDtos";
import { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import { OnDemandRequestScraper } from "@/shared/on-demand/OnDemandRequestScraper";
import type { OnDemandResultSender } from "@/shared/on-demand/OnDemandResultSender";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { CeneoSearchPageScraper } from "@/sites/ceneo/CeneoSearchPageScraper";
import { SkapiecSearchPageScraper } from "@/sites/skapiec/SkapiecSearchPageScraper";

if (existsSync(".env")) process.loadEnvFile();

// Real searches with the runners and attempts of the ceneo-search (proxies) and skapiec-search (direct) services;
// catches a changed block page, search results or shop offers
describe("live comparison search", () => {
  beforeAll(async () => {
    if (!process.env.PROXY_API_KEY) throw new Error("PROXY_API_KEY is missing, set it in .env");

    await OnDemandProxyPool.getInstance().load();
  });

  it.each([
    {
      site: "Ceneo",
      createRunner: () => new SearchRunner(new CeneoSearchPageScraper()),
      productUrl: /^https:\/\/www\.ceneo\.pl\/\d+$/,
    },
    {
      site: "Skąpiec",
      createRunner: () => new SearchRunner(new SkapiecSearchPageScraper(), true),
      productUrl: /^https:\/\/www\.skapiec\.pl\/.+/,
    },
  ])("reads the shop offers of the products found on $site", async ({ site, createRunner, productUrl }) => {
    const sender = { ok: vi.fn<(id: string, output: unknown) => void>(), failed: vi.fn() };
    const scraper = new OnDemandRequestScraper(createRunner(), sender as unknown as OnDemandResultSender);

    await scraper.execute({ id: "r1", input: { query: "bosch wiertarka" } });

    expect(sender.failed).not.toHaveBeenCalled();
    const { offers } = sender.ok.mock.calls[0][1] as SearchOutputDto;
    console.info(`${site}: ${offers.length} offers, ${offers.filter(({ image }) => image).length} with an image`);

    expect(offers.length).toBeGreaterThanOrEqual(5);
    for (const { name, url, price, marketplace } of offers) {
      expect(name).toBeTruthy();
      expect(url).toMatch(productUrl);
      expect(price).toBeGreaterThan(0);
      expect(marketplace).not.toBe("amazon");
    }
    // Every shop as "other" means the shop name selector broke
    expect(offers.some(({ marketplace }) => marketplace !== "other"), "no known shop").toBe(true);
  });
});
