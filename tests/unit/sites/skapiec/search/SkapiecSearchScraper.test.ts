import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { SkapiecSearchScraper } from "@/sites/skapiec/search/SkapiecSearchScraper";

describe("SkapiecSearchScraper", () => {
  it("polls skapiec/searches as skapiec", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 2, rps: 0, batchSize: 50 });
    const get = vi.spyOn(ApiService.getInstance(), "get").mockResolvedValue([]);
    const scraper = new SkapiecSearchScraper({} as OnDemandRunner);

    await scraper.scrape();

    expect(scraper.site).toBe("skapiec");
    expect(get).toHaveBeenCalledWith("skapiec/searches/scrap?batchSize=2");
  });
});
