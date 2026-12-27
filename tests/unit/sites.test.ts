import { beforeEach, describe, expect, it, vi } from "vitest";
import { createScraper } from "@/sites";
import { AmazonPdpScraper } from "@/sites/amazon/pdp/AmazonPdpScraper";
import { AmazonPlpScraper } from "@/sites/amazon/plp/AmazonPlpScraper";
import type { Site, Type } from "@/shared/args/types/args.types";
import { ArgsService } from "@/shared/args/ArgsService";
import { MetricsReporter } from "@/shared/metrics-reporter/MetricsReporter";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";

vi.mock("@/sites/amazon/pdp/AmazonPdpScraper", () => ({
  AmazonPdpScraper: vi.fn(function (this: { site: string }) {
    this.site = "amazon";
  }),
}));

vi.mock("@/sites/amazon/plp/AmazonPlpScraper", () => ({
  AmazonPlpScraper: vi.fn(function (this: { site: string }) {
    this.site = "amazon";
  }),
}));

const setup = (type: Type, site: Site = "amazon") => {
  const calls: string[] = [];
  vi.spyOn(ArgsService, "getInstance").mockReturnValue({
    getSiteFlag: () => site,
    getTypeFlag: () => type,
  } as unknown as ArgsService);
  vi.spyOn(TokenBucketQueue, "getInstance").mockReturnValue({
    start: vi.fn(() => calls.push("queue")),
  } as unknown as TokenBucketQueue);
  vi.spyOn(ScraperConfigService, "getInstance").mockReturnValue({
    load: vi.fn(async () => {
      calls.push("load");
    }),
    start: vi.fn(() => calls.push("start")),
  } as unknown as ScraperConfigService);
  vi.spyOn(ProxyService, "getInstance").mockReturnValue({
    load: vi.fn(async () => {
      calls.push("load");
    }),
    start: vi.fn(() => calls.push("proxyRefresh")),
  } as unknown as ProxyService);
  const start = vi.fn(() => calls.push("metrics"));
  vi.spyOn(MetricsReporter, "getInstance").mockReturnValue({
    start,
  } as unknown as MetricsReporter);
  return { calls, start };
};

describe("createScraper", () => {
  beforeEach(() => {
    vi.mocked(AmazonPdpScraper).mockClear();
    vi.mocked(AmazonPlpScraper).mockClear();
  });

  it("starts the queue, loads the config and starts its refresh, the metrics reporting, then loads proxies and starts their refresh", async () => {
    const { calls, start } = setup("pdp");

    await createScraper();

    expect(calls).toEqual(["queue", "load", "start", "metrics", "load", "proxyRefresh"]);
    expect(start).toHaveBeenCalledWith("amazon", "pdp");
  });

  it("returns the PDP scraper for pdp", async () => {
    setup("pdp");

    expect(await createScraper()).toBeInstanceOf(AmazonPdpScraper);
    expect(AmazonPlpScraper).not.toHaveBeenCalled();
  });

  it("returns the PLP scraper for plp", async () => {
    setup("plp");

    expect(await createScraper()).toBeInstanceOf(AmazonPlpScraper);
    expect(AmazonPdpScraper).not.toHaveBeenCalled();
  });

  it("starts metrics with the site and type", async () => {
    const { start } = setup("plp");

    await createScraper();

    expect(start).toHaveBeenCalledWith("amazon", "plp");
  });

  it("rejects a type the site does not have before loading anything", async () => {
    const { calls } = setup("pdp", "ceneo");

    await expect(createScraper()).rejects.toThrow("Unknown type pdp for site ceneo");
    expect(calls).toEqual([]);
  });

  it.each([
    ["ceneo", "search", "ceneo/search"],
    ["skapiec", "search", "skapiec/search"],
    ["allegro", "search", "allegro/search"],
    ["amazon", "details", "amazon/details"],
  ] as const)("returns the on-demand scraper of %s %s", async (site, type, path) => {
    setup(type, site);

    const scraper = await createScraper();

    expect(scraper).toBeInstanceOf(OnDemandScraper);
    expect(scraper.site).toBe(site);
    expect((scraper as unknown as { path: string }).path).toBe(path);
  });
});
