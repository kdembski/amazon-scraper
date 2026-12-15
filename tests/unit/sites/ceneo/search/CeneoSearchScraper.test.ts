import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { CeneoSearchScraper } from "@/sites/ceneo/search/CeneoSearchScraper";

describe("CeneoSearchScraper", () => {
  it("polls ceneo/searches as ceneo", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 2, rps: 0, batchSize: 50 });
    const get = vi.spyOn(ApiService.getInstance(), "get").mockResolvedValue([]);
    const scraper = new CeneoSearchScraper({} as OnDemandRunner);

    await scraper.scrape();

    expect(scraper.site).toBe("ceneo");
    expect(get).toHaveBeenCalledWith("ceneo/searches/scrap?batchSize=2");
  });
});
