import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { Shutdown } from "@/shared/common/utils/Shutdown";
import type { OnDemandRequestScraper } from "@/shared/on-demand/OnDemandRequestScraper";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import type { OnDemandRequestDto } from "@/shared/on-demand/dtos/OnDemandDtos";
import type { ApiService } from "@/shared/backend/ApiService";
import type { ScraperConfigService } from "@/shared/backend/ScraperConfigService";

const request = (id: string): OnDemandRequestDto => ({ id, input: { queries: ["a"] } });

const setup = (batchSize = 3) => {
  const requestScraper = {
    inFlight: 0,
    execute: vi.fn(() => {
      requestScraper.inFlight++;
      return new Promise<void>(() => {});
    }),
  };
  const api = { send: vi.fn<(path: string) => Promise<OnDemandRequestDto[]>>(async () => []) };
  const config = { get: vi.fn(() => ({ concurrency: 10, rps: 0, batchSize })) };
  const shutdown = new Shutdown();
  const scraper = new OnDemandScraper(
    "ceneo",
    "search",
    {} as OnDemandRunnerI,
    requestScraper as unknown as OnDemandRequestScraper,
    api as unknown as ApiService,
    config as unknown as ScraperConfigService,
    shutdown
  );
  return { scraper, requestScraper, api, shutdown };
};

describe("OnDemandScraper", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("asks for as many requests as there are free slots and executes each", async () => {
    const { scraper, requestScraper, api } = setup(3);
    api.send.mockResolvedValueOnce([request("r1")]);

    await scraper.scrape();
    await scraper.scrape();

    expect(api.send).toHaveBeenNthCalledWith(1, "ceneo/search/claim?batchSize=3");
    expect(api.send).toHaveBeenNthCalledWith(2, "ceneo/search/claim?batchSize=2");
    expect(requestScraper.execute).toHaveBeenCalledWith(request("r1"));
  });

  it("skips the batch load when every slot is busy", async () => {
    const { scraper, api } = setup(1);
    api.send.mockResolvedValueOnce([request("r1")]);

    await scraper.scrape();
    await scraper.scrape();

    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it("keeps polling after a failed batch load", async () => {
    const { scraper, api } = setup();
    api.send.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await scraper.scrape();
    await scraper.scrape();

    expect(api.send).toHaveBeenCalledTimes(2);
  });

  it("claims nothing once the shutdown started", async () => {
    const { scraper, api, shutdown } = setup();

    void scraper.execute();
    await vi.advanceTimersByTimeAsync(0);
    await shutdown.run();
    await vi.advanceTimersByTimeAsync(5000);

    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it("polls every second", async () => {
    const { scraper, api } = setup();

    void scraper.execute();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.send).toHaveBeenCalledTimes(2);
  });
});
