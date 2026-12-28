import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmazonPlpScraper } from "@/sites/amazon/plp/AmazonPlpScraper";
import { AmazonPlpCrawl } from "@/sites/amazon/plp/AmazonPlpCrawl";
import type { AmazonPlpPageScraper } from "@/sites/amazon/plp/AmazonPlpPageScraper";
import { Shutdown } from "@/shared/common/utils/Shutdown";
import { fakeApiService } from "@@tests/support/fakes";

const electronics = { id: 1, name: "electronics", scrapedAt: null };

// Every category scrape stays pending until the test finishes it
const setup = () => {
  const api = fakeApiService();
  const shutdown = new Shutdown();
  const finishers: (() => void)[] = [];
  const pageExecute = vi.fn(
    (_crawl: AmazonPlpCrawl) => new Promise<void>((resolve) => finishers.push(resolve))
  );
  const pageScraper = { execute: pageExecute } as unknown as AmazonPlpPageScraper;
  const scraper = new AmazonPlpScraper(api.service, pageScraper, shutdown);
  return { shutdown, api, pageExecute, finishers, scraper };
};

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("AmazonPlpScraper", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("scrapes the next category right after the previous one finishes", async () => {
    const { api, pageExecute, finishers, scraper } = setup();
    api.send.mockResolvedValue(electronics);

    scraper.execute();
    await flush();

    expect(api.send).toHaveBeenCalledWith("amazon/ads/categories/claim");
    expect(pageExecute).toHaveBeenCalledWith(expect.objectContaining({ category: "electronics" }));
    expect(api.send).toHaveBeenCalledTimes(1);

    finishers[0]();
    await flush();

    expect(api.send).toHaveBeenCalledTimes(2);
    expect(pageExecute).toHaveBeenCalledTimes(2);
  });

  it("claims no category once the shutdown started", async () => {
    const { api, finishers, scraper, shutdown } = setup();
    api.send.mockResolvedValue(electronics);

    const done = scraper.execute();
    await flush();
    await shutdown.run();
    finishers[0]();
    await done;

    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it("asks for the category again a minute after loading fails", async () => {
    const { api, pageExecute, scraper } = setup();
    api.send.mockRejectedValueOnce(new Error("down")).mockResolvedValue(electronics);

    scraper.execute();
    await flush();
    expect(api.send).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith("plp: category scrape failed", "down");

    await vi.advanceTimersByTimeAsync(59 * 1000);
    expect(api.send).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(api.send).toHaveBeenCalledTimes(2);
    expect(pageExecute).toHaveBeenCalledWith(expect.objectContaining({ category: "electronics" }));
  });

  it("asks for the category again a minute after scraping it fails", async () => {
    const { api, pageExecute, scraper } = setup();
    api.send.mockResolvedValue(electronics);
    pageExecute.mockRejectedValueOnce(new Error("down"));

    scraper.execute();
    await vi.advanceTimersByTimeAsync(59 * 1000);
    expect(pageExecute).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(pageExecute).toHaveBeenCalledTimes(2);
  });
});
