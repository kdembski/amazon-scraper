import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { AmazonDetailsScraper } from "@/sites/amazon/details/AmazonDetailsScraper";

describe("AmazonDetailsScraper", () => {
  it("polls amazon/products as amazon", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 2, rps: 0, batchSize: 50 });
    const get = vi.spyOn(ApiService.getInstance(), "get").mockResolvedValue([]);
    const scraper = new AmazonDetailsScraper({} as OnDemandRunner);

    await scraper.scrape();

    expect(scraper.site).toBe("amazon");
    expect(get).toHaveBeenCalledWith("amazon/products/scrap?batchSize=2");
  });
});
