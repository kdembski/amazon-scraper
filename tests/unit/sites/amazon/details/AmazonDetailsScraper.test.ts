import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { AmazonDetailsScraper } from "@/sites/amazon/details/AmazonDetailsScraper";

describe("AmazonDetailsScraper", () => {
  it("polls amazon/details as amazon", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 10, rps: 0, batchSize: 2 });
    const send = vi.spyOn(ApiService.getInstance(), "send").mockResolvedValue([]);
    const scraper = new AmazonDetailsScraper({} as OnDemandRunnerI);

    await scraper.scrape();

    expect(scraper.site).toBe("amazon");
    expect(send).toHaveBeenCalledWith("amazon/details/claim?batchSize=2");
  });
});
