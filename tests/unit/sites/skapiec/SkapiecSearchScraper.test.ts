import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { SkapiecSearchScraper } from "@/sites/skapiec/SkapiecSearchScraper";

describe("SkapiecSearchScraper", () => {
  it("polls skapiec/search as skapiec", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 10, rps: 0, batchSize: 2 });
    const send = vi.spyOn(ApiService.getInstance(), "send").mockResolvedValue([]);
    const scraper = new SkapiecSearchScraper({} as OnDemandRunnerI);

    await scraper.scrape();

    expect(scraper.site).toBe("skapiec");
    expect(send).toHaveBeenCalledWith("skapiec/search/claim?batchSize=2");
  });

  it("searches direct", () => {
    const scraper = new SkapiecSearchScraper() as unknown as { requestScraper: { runner: OnDemandRunnerI } };

    expect(scraper.requestScraper.runner.direct).toBe(true);
  });
});
