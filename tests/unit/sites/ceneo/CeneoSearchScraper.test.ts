import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { CeneoSearchScraper } from "@/sites/ceneo/CeneoSearchScraper";

describe("CeneoSearchScraper", () => {
  it("polls ceneo/search as ceneo", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 10, rps: 0, batchSize: 2 });
    const send = vi.spyOn(ApiService.getInstance(), "send").mockResolvedValue([]);
    const scraper = new CeneoSearchScraper({} as OnDemandRunnerI);

    await scraper.scrape();

    expect(scraper.site).toBe("ceneo");
    expect(send).toHaveBeenCalledWith("ceneo/search/claim?batchSize=2");
  });
});
