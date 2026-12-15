import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ON_DEMAND_DEADLINE_MS, OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import type { OnDemandRequest, OnDemandResult, OnDemandRunner } from "@/shared/on-demand/on-demand.types";
import type { ProxySession } from "@/shared/on-demand/ProxySession";
import type { ApiService } from "@/shared/backend/ApiService";
import type { BatchSender } from "@/shared/backend/BatchSender";
import type { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { MetricsService } from "@/shared/metrics/MetricsService";

const request = (id: string, input: unknown = { queries: ["a"] }): OnDemandRequest => ({ id, input });

const setup = (runner: OnDemandRunner, concurrency = 3) => {
  let picks = 0;
  const pool = { load: vi.fn(), start: vi.fn(), pick: vi.fn(() => `http://proxy${++picks}`) };
  const api = { get: vi.fn<(path: string) => Promise<OnDemandRequest[]>>(async () => []) };
  const config = { get: vi.fn(() => ({ concurrency, rps: 0, batchSize: 50 })) };
  const metrics = { increment: vi.fn() };
  const sender = { add: vi.fn() };
  const createSession = vi.fn((url: string) => ({ url }) as unknown as ProxySession);
  const scraper = new OnDemandScraper(
    "ceneo",
    "ceneo/searches",
    runner,
    pool as unknown as OnDemandProxyPool,
    api as unknown as ApiService,
    config as unknown as ScraperConfigService,
    metrics as unknown as MetricsService,
    sender as unknown as BatchSender<OnDemandResult>,
    createSession
  );
  return { scraper, pool, api, metrics, sender, createSession };
};

const flush = () => vi.advanceTimersByTimeAsync(0);

describe("OnDemandScraper", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is the given site", () => {
    expect(setup(async () => ({})).scraper.site).toBe("ceneo");
  });

  it("asks for as many requests as there are free slots", async () => {
    const { scraper, api } = setup(() => new Promise(() => {}), 3);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await scraper.tick();

    expect(api.get).toHaveBeenNthCalledWith(1, "ceneo/searches/scrap?batchSize=3");
    expect(api.get).toHaveBeenNthCalledWith(2, "ceneo/searches/scrap?batchSize=2");
  });

  it("skips the poll when every slot is busy", async () => {
    const { scraper, api } = setup(() => new Promise(() => {}), 1);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await scraper.tick();

    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("posts ok with the runner output, running it on a proxy session", async () => {
    const runner = vi.fn(async () => ({ offers: [] }));
    const { scraper, api, sender, createSession } = setup(runner);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await flush();

    expect(createSession).toHaveBeenCalledWith("http://proxy1");
    expect(runner).toHaveBeenCalledWith({ queries: ["a"] }, { url: "http://proxy1" });
    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "ok", output: { offers: [] } });
  });

  it("retries a failed attempt on a new proxy session", async () => {
    const runner = vi
      .fn<OnDemandRunner>()
      .mockRejectedValueOnce(new OnDemandError("blocked"))
      .mockResolvedValueOnce({ details: "x" });
    const { scraper, api, sender, createSession } = setup(runner);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await flush();

    expect(createSession.mock.calls.map(([url]) => url)).toEqual(["http://proxy1", "http://proxy2"]);
    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "ok", output: { details: "x" } });
  });

  it("fails with the last attempt's code after 3 attempts", async () => {
    const runner = vi.fn(async () => {
      throw new OnDemandError("turnstile");
    });
    const { scraper, api, sender } = setup(runner);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await flush();

    expect(runner).toHaveBeenCalledTimes(3);
    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "failed", error: "turnstile" });
  });

  it("does not retry a parse_error", async () => {
    const runner = vi.fn(async () => {
      throw new OnDemandError("parse_error");
    });
    const { scraper, api, sender } = setup(runner);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await flush();

    expect(runner).toHaveBeenCalledTimes(1);
    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "failed", error: "parse_error" });
  });

  it("fails with timeout at the deadline and frees the slot", async () => {
    const { scraper, api, sender } = setup(() => new Promise(() => {}), 1);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await vi.advanceTimersByTimeAsync(ON_DEMAND_DEADLINE_MS - 1);
    expect(sender.add).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await scraper.tick();

    expect(ON_DEMAND_DEADLINE_MS).toBe(25_000);
    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "failed", error: "timeout" });
    expect(api.get).toHaveBeenLastCalledWith("ceneo/searches/scrap?batchSize=1");
  });

  it("starts no further attempt once the deadline has passed", async () => {
    const runner = vi.fn(
      () =>
        new Promise((_, reject) =>
          setTimeout(() => reject(new OnDemandError("blocked")), ON_DEMAND_DEADLINE_MS + 1000)
        )
    );
    const { scraper, api, sender } = setup(runner);
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await vi.advanceTimersByTimeAsync(ON_DEMAND_DEADLINE_MS + 5000);

    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "failed", error: "timeout" });
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it("keeps polling after a failed poll", async () => {
    const { scraper, api } = setup(async () => ({}));
    api.get.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await scraper.tick();
    await scraper.tick();

    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("counts requests by outcome and their time", async () => {
    const { scraper, api, metrics } = setup(async () => ({}));
    api.get.mockResolvedValueOnce([request("r1")]);

    await scraper.tick();
    await flush();

    expect(metrics.increment).toHaveBeenCalledWith("on_demand", { outcome: "ok" });
    expect(metrics.increment).toHaveBeenCalledWith("on_demand_ms", {}, expect.any(Number));
  });

  it("loads the proxies and starts their refresh before polling", async () => {
    const { scraper, pool, api } = setup(async () => ({}));
    api.get.mockImplementation(async () => {
      throw new Error("stop");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    void scraper.execute();
    await flush();

    expect(pool.load).toHaveBeenCalled();
    expect(pool.start).toHaveBeenCalled();
    expect(api.get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.get).toHaveBeenCalledTimes(2);
  });
});
