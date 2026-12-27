import { describe, expect, it, vi } from "vitest";
import { cronJobs } from "@@tests/support/cron";
import { resetSingleton } from "@@tests/support/singleton";
import { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import type { ProxyList } from "@/shared/http/proxy/ProxyList";
import type { ProxyPlan } from "@/shared/http/shared/types/http.types";

const listOf = (plans: ProxyPlan[]) => ({ load: vi.fn(async () => plans) }) as unknown as ProxyList;

vi.mock("cron", async () => (await import("@@tests/support/cron")).cronModule);

const Pool = OnDemandProxyPool as unknown as new (list: ProxyList, random?: () => number) => OnDemandProxyPool;

const sequence = (...values: number[]) => () => values.shift() ?? 0;

describe("OnDemandProxyPool", () => {
  it("picks from the plan the weight points at", async () => {
    const list = listOf([
      { urls: ["http://a"], weight: 1 },
      { urls: ["http://b"], weight: 3 },
    ]);
    const pool = new Pool(list, sequence(0.5, 0));

    await pool.load();

    expect(pool.pick()).toBe("http://b");
  });

  it("picks a url inside the plan at random", async () => {
    const pool = new Pool(
      listOf([{ urls: ["http://a", "http://b", "http://c"], weight: 1 }]),
      sequence(0, 0.7)
    );

    await pool.load();

    expect(pool.pick()).toBe("http://c");
  });

  it("skips plans without urls", async () => {
    const pool = new Pool(
      listOf([
        { urls: [], weight: 100 },
        { urls: ["http://b"], weight: 1 },
      ]),
      sequence(0, 0)
    );

    await pool.load();

    expect(pool.pick()).toBe("http://b");
  });

  it("picks any plan when all weights are 0", async () => {
    const pool = new Pool(listOf([{ urls: ["http://a"], weight: 0 }]), sequence(0.5, 0, 0));

    await pool.load();

    expect(pool.pick()).toBe("http://a");
  });

  it.each([
    [false, undefined, "http://a"],
    [true, undefined, undefined],
    [true, "1", "http://a"],
  ])("gives the url for direct %s with NO_DIRECT %s", async (direct, noDirect, url) => {
    vi.stubEnv("NO_DIRECT", noDirect);
    const pool = new Pool(listOf([{ urls: ["http://a"], weight: 1 }]));

    await pool.load();

    expect(pool.getUrl(direct)).toBe(url);
    vi.unstubAllEnvs();
  });

  it("throws ERR_NO_PROXY before loading", () => {
    const pool = new Pool(listOf([]));

    expect(() => pool.pick()).toThrow(expect.objectContaining({ code: "ERR_NO_PROXY" }));
  });

  it("is a singleton", () => {
    resetSingleton(OnDemandProxyPool);

    expect(OnDemandProxyPool.getInstance()).toBe(OnDemandProxyPool.getInstance());
  });

  it("reloads the plans every hour", async () => {
    const list = listOf([{ urls: ["http://a"], weight: 1 }]);
    const pool = new Pool(list);

    pool.start();
    const job = cronJobs.at(-1)!;
    await job.onTick();

    expect(job.start).toHaveBeenCalled();

    expect(job.cronTime).toBe("0 0 */1 * * *");
    expect(list.load).toHaveBeenCalledTimes(1);
  });
});
