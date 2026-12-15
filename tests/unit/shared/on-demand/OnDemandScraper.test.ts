import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import type { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import type { OnDemandRequestScraper } from "@/shared/on-demand/OnDemandRequestScraper";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import type { OnDemandRequest } from "@/shared/on-demand/on-demand.types";
import type { ApiService } from "@/shared/backend/ApiService";
import type { ScraperConfigService } from "@/shared/backend/ScraperConfigService";

const request = (id: string): OnDemandRequest => ({ id, input: { queries: ["a"] } });

const setup = (concurrency = 3) => {
  const requestScraper = {
    inFlight: 0,
    execute: vi.fn(() => {
      requestScraper.inFlight++;
      return new Promise<void>(() => {});
    }),
  };
  const pool = { load: vi.fn(), start: vi.fn() };
  const api = { get: vi.fn<(path: string) => Promise<OnDemandRequest[]>>(async () => []) };
  const config = { get: vi.fn(() => ({ concurrency, rps: 0, batchSize: 50 })) };
  const scraper = new OnDemandScraper(
    "ceneo",
    "ceneo/searches",
    {} as OnDemandRunner,
    requestScraper as unknown as OnDemandRequestScraper,
    pool as unknown as OnDemandProxyPool,
    api as unknown as ApiService,
    config as unknown as ScraperConfigService
  );
  return { scraper, requestScraper, pool, api };
};

describe("OnDemandScraper", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is the given site", () => {
    expect(setup().scraper.site).toBe("ceneo");
  });

  it("asks for as many requests as there are free slots and executes each", async () => {
    const { scraper, requestScraper, api } = setup(3);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.scrape();
    await scraper.scrape();

    expect(api.get).toHaveBeenNthCalledWith(1, "ceneo/searches/scrap?batchSize=3");
    expect(api.get).toHaveBeenNthCalledWith(2, "ceneo/searches/scrap?batchSize=2");
    expect(requestScraper.execute).toHaveBeenCalledWith(request("r1"));
  });

  it("skips the batch load when every slot is busy", async () => {
    const { scraper, api } = setup(1);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.scrape();
    await scraper.scrape();

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("keeps polling after a failed batch load", async () => {
    const { scraper, api } = setup();
    api.get.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await scraper.scrape();
    await scraper.scrape();

    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("loads the proxies and starts their refresh before polling every second", async () => {
    const { scraper, pool, api } = setup();

    void scraper.execute();
    await vi.advanceTimersByTimeAsync(0);

    expect(pool.load).toHaveBeenCalled();
    expect(pool.start).toHaveBeenCalled();
    expect(api.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.get).toHaveBeenCalledTimes(2);
  });
});
