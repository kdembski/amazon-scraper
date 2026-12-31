import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ON_DEMAND_SEND_MARGIN_MS, OnDemandRequestScraper } from "@/shared/on-demand/OnDemandRequestScraper";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { ProxyService } from "@/shared/http/proxy/ProxyService";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { OnDemandResultSender } from "@/shared/on-demand/OnDemandResultSender";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import type { MetricsService } from "@/shared/metrics/MetricsService";

const request = { id: "r1", input: { queries: ["a"] } };

const setup = (execute: OnDemandRunnerI["execute"], direct?: boolean, maxAttempts?: number) => {
  let picks = 0;
  const runner = { execute: vi.fn(execute), direct, maxAttempts };
  const proxyService = { getProxyUrl: vi.fn((direct?: boolean) => (direct ? undefined : `http://proxy${++picks}`)) };
  const resultSender = { ok: vi.fn(), failed: vi.fn() };
  const metrics = { increment: vi.fn(), gauge: vi.fn() };
  const createClient = vi.fn((url: string | undefined, _signal: AbortSignal) => ({ url }) as unknown as OnDemandClient);
  const requestScraper = new OnDemandRequestScraper(
    runner,
    resultSender as unknown as OnDemandResultSender,
    proxyService as unknown as ProxyService,
    metrics as unknown as MetricsService,
    createClient
  );
  return { requestScraper, runner, resultSender, metrics, createClient };
};

const blocked = () => Promise.reject(new OnDemandError("blocked"));

describe("OnDemandRequestScraper", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sends ok with the runner output, running it on a client of a picked proxy", async () => {
    const { requestScraper, runner, resultSender, createClient } = setup(async () => ({ offers: [] }));

    await requestScraper.execute(request);

    expect(createClient).toHaveBeenCalledWith("http://proxy1", expect.any(AbortSignal));
    expect(runner.execute).toHaveBeenCalledWith({ queries: ["a"] }, { url: "http://proxy1" });
    expect(resultSender.ok).toHaveBeenCalledWith("r1", { offers: [] });
  });

  it("runs a direct runner on a client without a proxy", async () => {
    const { requestScraper, createClient } = setup(async () => ({ details: "x" }), true);

    await requestScraper.execute(request);

    expect(createClient).toHaveBeenCalledWith(undefined, expect.any(AbortSignal));
  });

  it("retries a failed attempt on a client of a new proxy", async () => {
    const { requestScraper, runner, resultSender, createClient } = setup(async () => ({ details: "x" }));
    runner.execute.mockImplementationOnce(blocked);

    void requestScraper.execute(request);
    await vi.advanceTimersByTimeAsync(1000);

    expect(createClient.mock.calls.map(([url]) => url)).toEqual(["http://proxy1", "http://proxy2"]);
    expect(resultSender.ok).toHaveBeenCalledWith("r1", { details: "x" });
  });

  it("fails with the last attempt's code after 6 attempts", async () => {
    const { requestScraper, runner, resultSender } = setup(() => Promise.reject(new OnDemandError("turnstile")));

    void requestScraper.execute(request);
    await vi.advanceTimersByTimeAsync(15_000);

    expect(runner.execute).toHaveBeenCalledTimes(6);
    expect(resultSender.failed).toHaveBeenCalledWith("r1", "turnstile");
  });

  it("waits 1, 2 and then 4 seconds between attempts", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const startedAt = Date.now();
    const starts: number[] = [];
    const { requestScraper } = setup(() => {
      starts.push(Date.now() - startedAt);
      return blocked();
    });

    void requestScraper.execute(request);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(starts).toEqual([0, 1000, 3000, 7000, 11_000, 15_000]);
  });

  it("starts no further attempt when the deadline passes during a wait", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    const { requestScraper, runner, resultSender } = setup(blocked);

    void requestScraper.execute({ ...request, timeoutMs: 3000 });
    await vi.advanceTimersByTimeAsync(60_000);

    expect(runner.execute).toHaveBeenCalledTimes(2);
    expect(resultSender.failed).toHaveBeenCalledExactlyOnceWith("r1", "timeout");
  });

  it("stops after the runner's maxAttempts", async () => {
    const { requestScraper, runner, resultSender } = setup(blocked, true, 1);

    await requestScraper.execute(request);

    expect(runner.execute).toHaveBeenCalledTimes(1);
    expect(resultSender.failed).toHaveBeenCalledWith("r1", "blocked");
  });

  it("does not retry a parse_error", async () => {
    const { requestScraper, runner, resultSender } = setup(() => Promise.reject(new OnDemandError("parse_error")));

    await requestScraper.execute(request);

    expect(runner.execute).toHaveBeenCalledTimes(1);
    expect(resultSender.failed).toHaveBeenCalledWith("r1", "parse_error");
  });

  it("fails with timeout at the backend's timeoutMs less the send margin and frees its slot", async () => {
    const { requestScraper, resultSender } = setup(() => new Promise(() => {}));

    void requestScraper.execute({ ...request, timeoutMs: 10_000 });
    expect(requestScraper.inFlight).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000 - ON_DEMAND_SEND_MARGIN_MS - 1);
    expect(resultSender.failed).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(resultSender.failed).toHaveBeenCalledWith("r1", "timeout");
    expect(requestScraper.inFlight).toBe(0);
  });

  it("aborts the client's signal at the deadline", async () => {
    const { requestScraper, createClient } = setup(() => new Promise(() => {}));

    void requestScraper.execute({ ...request, timeoutMs: 10_000 });
    const [, signal] = createClient.mock.calls[0];
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000 - ON_DEMAND_SEND_MARGIN_MS);

    expect(signal.aborted).toBe(true);
  });

  it("has no deadline without timeoutMs", async () => {
    const { requestScraper, resultSender } = setup(() => new Promise(() => {}));

    void requestScraper.execute(request);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

    expect(resultSender.failed).not.toHaveBeenCalled();
    expect(requestScraper.inFlight).toBe(1);
  });

  it("starts no further attempt once the deadline has passed", async () => {
    const { requestScraper, runner, resultSender } = setup(
      () => new Promise((_, reject) => setTimeout(() => reject(new OnDemandError("blocked")), 11_000))
    );

    void requestScraper.execute({ ...request, timeoutMs: 10_000 });
    await vi.advanceTimersByTimeAsync(15_000);

    expect(resultSender.failed).toHaveBeenCalledWith("r1", "timeout");
    expect(runner.execute).toHaveBeenCalledTimes(1);
  });

  it("counts requests by outcome and their time, and reports those in flight", async () => {
    const { requestScraper, metrics } = setup(async () => ({}));

    await requestScraper.execute(request);

    expect(metrics.increment).toHaveBeenCalledWith("on_demand", { outcome: "ok" });
    expect(metrics.increment).toHaveBeenCalledWith("on_demand_ms", {}, expect.any(Number));
    expect(metrics.gauge).toHaveBeenCalledWith("on_demand_in_flight", expect.any(Function));
  });
});
