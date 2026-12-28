import { describe, expect, it, vi } from "vitest";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { AllegroSearchScraper } from "@/sites/allegro/AllegroSearchScraper";

describe("AllegroSearchScraper", () => {
  it("polls allegro/search as allegro", async () => {
    vi.spyOn(ScraperConfigService.getInstance(), "get").mockReturnValue({ concurrency: 1, rps: 0, batchSize: 1 });
    const send = vi.spyOn(ApiService.getInstance(), "send").mockResolvedValue([]);
    const scraper = new AllegroSearchScraper({} as OnDemandRunnerI);

    await scraper.scrape();

    expect(scraper.site).toBe("allegro");
    expect(send).toHaveBeenCalledWith("allegro/search/claim?batchSize=1");
  });

  it("searches direct in one attempt", () => {
    const scraper = new AllegroSearchScraper() as unknown as { requestScraper: { runner: OnDemandRunnerI } };

    expect(scraper.requestScraper.runner.direct).toBe(true);
    expect(scraper.requestScraper.runner.maxAttempts).toBe(1);
  });
});
