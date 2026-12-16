import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { SkapiecSearchScraper } from "@/sites/skapiec/SkapiecSearchScraper";

describe("SkapiecSearchScraper", () => {
  it("polls skapiec/search as skapiec", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 10, rps: 0, batchSize: 2 });
    const get = vi.spyOn(ApiService.getInstance(), "get").mockResolvedValue([]);
    const scraper = new SkapiecSearchScraper({} as OnDemandRunner);

    await scraper.scrape();

    expect(scraper.site).toBe("skapiec");
    expect(get).toHaveBeenCalledWith("skapiec/search/scrap?batchSize=2");
  });

  it("searches direct", () => {
    const scraper = new SkapiecSearchScraper() as unknown as { requestScraper: { runner: OnDemandRunner } };

    expect(scraper.requestScraper.runner.direct).toBe(true);
  });
});
