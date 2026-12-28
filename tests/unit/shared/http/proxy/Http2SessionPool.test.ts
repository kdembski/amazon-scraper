import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Http2SessionPool } from "@/shared/http/proxy/Http2SessionPool";
import type { Http2Endpoint } from "@/shared/http/proxy/Http2Endpoint";
import type { ShopConnector } from "@/shared/http/proxy/ShopConnector";
import type { DirectBlockOutcome } from "@/shared/http/shared/types/http.types";

const first = "http://u1:p1@1.1.1.1:8080";
const second = "http://u2:p2@2.2.2.2:8081";
const de = "www.amazon.de";

const setup = () => {
  const connector = { connect: vi.fn().mockResolvedValue({}) };
  const pool = new Http2SessionPool(
    vi.fn(),
    undefined,
    undefined,
    undefined,
    connector as unknown as ShopConnector
  );

  return { pool, connector };
};

const stub = (endpoint: Http2Endpoint) => {
  const idle = new Set<string>();
  const methods = {
    hasIdle: vi.spyOn(endpoint, "hasIdle").mockImplementation((host) => idle.has(host)),
    closeIdle: vi.spyOn(endpoint, "closeIdle").mockImplementation(() => {}),
    destroy: vi.spyOn(endpoint, "destroy").mockImplementation(() => {}),
  };

  return { idle, ...methods };
};

describe("Http2SessionPool", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reuses one endpoint per proxy", () => {
    const { pool } = setup();
    const endpoint = pool.get(first);

    expect(endpoint).toBeInstanceOf(EventEmitter);
    expect(pool.get(first)).toBe(endpoint);
    expect(pool.get(second)).not.toBe(endpoint);
    expect(endpoint.route).toBe("proxy");
  });

  it("reuses one endpoint per IP family", () => {
    const { pool } = setup();

    expect(pool.getDirect(6).route).toBe("direct6");
    expect(pool.getDirect(4).route).toBe("direct4");
    expect(pool.getDirect(4)).toBe(pool.getDirect(4));
    expect(pool.getDirect(4)).not.toBe(pool.getDirect(6));
  });

  it("names the route of an endpoint", () => {
    const { pool } = setup();

    expect(pool.getDirect(6).route).toBe("direct6");
    expect(pool.get(first).route).toBe("proxy");
  });

  it("connects proxy endpoints through the proxy and direct ones directly", async () => {
    const { pool, connector } = setup();
    const signal = new AbortController().signal;
    const fingerprint = {} as never;

    await (pool.get(first) as any).connect(de, fingerprint, signal);
    await (pool.getDirect(6) as any).connect(de, fingerprint, signal);

    expect(connector.connect).toHaveBeenNthCalledWith(1, de, "proxy", fingerprint, signal, first);
    expect(connector.connect).toHaveBeenNthCalledWith(2, de, "direct6", fingerprint, signal);
  });

  it("gives proxies one stream and direct endpoints a hundred", () => {
    const { pool } = setup();

    expect((pool.get(first) as any).maxStreams).toBe(1);
    expect((pool.getDirect(4) as any).maxStreams).toBe(100);
  });

  describe("report", () => {
    const MINUTE = 60 * 1000;

    // Reports outcome n times; returns the last result
    const repeat = (pool: Http2SessionPool, endpoint: Http2Endpoint, outcome: DirectBlockOutcome | undefined, n: number) => {
      for (let i = 1; i < n; i++) pool.report(endpoint, de, outcome);
      return pool.report(endpoint, de, outcome);
    };

    beforeEach(() => {
      vi.useFakeTimers();
    });

    it("leaves proxy endpoints alone", () => {
      const { pool } = setup();
      const endpoint = pool.get(first);
      const { closeIdle } = stub(endpoint);

      expect(repeat(pool, endpoint, "throttled", 100)).toBeUndefined();

      expect(closeIdle).not.toHaveBeenCalled();
    });

    it("does not block a direct endpoint on ok responses", () => {
      const { pool } = setup();
      const direct = pool.getDirect(6);
      const { closeIdle } = stub(direct);

      expect(repeat(pool, direct, undefined, 100)).toBeUndefined();

      expect(closeIdle).not.toHaveBeenCalled();
      expect(pool.isDirectBlocked(6, de)).toBe(false);
    });

    it("blocks a direct endpoint for the host for 1 minute after 20% of 100 blocked responses spanning 30 s within 2 minutes", () => {
      const { pool } = setup();
      const direct = pool.getDirect(6);
      const { closeIdle } = stub(direct);
      repeat(pool, direct, undefined, 80);
      vi.advanceTimersByTime(30 * 1000 - 1);

      expect(repeat(pool, direct, "blocked", 20)).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(pool.report(direct, de, "blocked")).toBe("blocked");

      expect(closeIdle).toHaveBeenCalledTimes(1);
      expect(closeIdle).toHaveBeenCalledWith(de);
      expect(pool.isDirectBlocked(6, de)).toBe(true);
      expect(pool.isDirectBlocked(4, de)).toBe(false);
      expect(pool.isDirectBlocked(6, "www.amazon.fr")).toBe(false);
      vi.advanceTimersByTime(MINUTE);
      expect(pool.isDirectBlocked(6, de)).toBe(false);
    });

    it("blocks a direct endpoint for the host for 15 minutes after 95% of 100 throttled responses spanning 5 minutes within 10 minutes", () => {
      const { pool } = setup();
      const direct = pool.getDirect(4);
      const { closeIdle } = stub(direct);
      repeat(pool, direct, "throttled", 100);
      vi.advanceTimersByTime(5 * MINUTE - 1);

      expect(pool.report(direct, de, "throttled")).toBeUndefined();
      vi.advanceTimersByTime(1);
      expect(pool.report(direct, de, "throttled")).toBe("throttled");

      expect(closeIdle).toHaveBeenCalledWith(de);
      expect(pool.isDirectBlocked(4, de)).toBe(true);
      expect(pool.isDirectBlocked(6, de)).toBe(false);
      vi.advanceTimersByTime(15 * MINUTE - 1);
      expect(pool.isDirectBlocked(4, de)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(pool.isDirectBlocked(4, de)).toBe(false);
    });

    it("does not throttle a direct endpoint below 95% throttled responses", () => {
      const { pool } = setup();
      const direct = pool.getDirect(4);
      stub(direct);
      repeat(pool, direct, undefined, 6);
      repeat(pool, direct, "throttled", 94);
      vi.advanceTimersByTime(5 * MINUTE);

      expect(pool.report(direct, de, "throttled")).toBeUndefined();
      expect(pool.isDirectBlocked(4, de)).toBe(false);
    });

    it("closes sessions of a blocked direct endpoint freed later", () => {
      const { pool } = setup();
      const direct = pool.getDirect(4);
      const { closeIdle } = stub(direct);
      repeat(pool, direct, "throttled", 100);
      vi.advanceTimersByTime(5 * MINUTE);
      pool.report(direct, de, "throttled");
      closeIdle.mockClear();

      direct.emit("free", de);
      direct.emit("free", "www.amazon.fr");

      expect(closeIdle).toHaveBeenCalledTimes(1);
      expect(closeIdle).toHaveBeenCalledWith(de);
    });

    it("keeps sessions of a direct endpoint freed while it is not blocked", () => {
      const { pool } = setup();
      const direct = pool.getDirect(4);
      const { closeIdle } = stub(direct);

      direct.emit("free", de);

      expect(closeIdle).not.toHaveBeenCalled();
    });
  });

  describe("takeLastFree", () => {
    const accept = () => true;

    it("returns the proxy whose session to the host was freed last and still idles", () => {
      const { pool } = setup();
      const a = stub(pool.get(first));
      const b = stub(pool.get(second));
      a.idle.add(de);
      b.idle.add(de);
      pool.get(first).emit("free", de);
      pool.get(second).emit("free", de);

      expect(pool.takeLastFree(de, accept)).toBe(second);
      expect(pool.takeLastFree(de, accept)).toBe(first);
      expect(pool.takeLastFree(de, accept)).toBeUndefined();
    });

    it("drops proxies without an idle session", () => {
      const { pool } = setup();
      stub(pool.get(first));
      pool.get(first).emit("free", de);

      expect(pool.takeLastFree(de, accept)).toBeUndefined();
    });

    it("skips proxies the caller does not accept", () => {
      const { pool } = setup();
      stub(pool.get(first)).idle.add(de);
      pool.get(first).emit("free", de);

      expect(pool.takeLastFree(de, () => false)).toBeUndefined();
      expect(pool.takeLastFree(de, accept)).toBe(first);
    });

    it("returns undefined for a host without freed sessions", () => {
      expect(setup().pool.takeLastFree(de, accept)).toBeUndefined();
    });
  });

  describe("retain", () => {
    it("destroys endpoints of proxies that are not kept, not direct ones", () => {
      const { pool } = setup();
      const removed = pool.get(first);
      const kept = pool.get(second);
      const direct = pool.getDirect(4);
      const destroyRemoved = stub(removed).destroy;
      const destroyKept = stub(kept).destroy;
      const destroyDirect = stub(direct).destroy;

      pool.retain([second]);

      expect(destroyRemoved).toHaveBeenCalled();
      expect(destroyKept).not.toHaveBeenCalled();
      expect(destroyDirect).not.toHaveBeenCalled();
      expect(pool.get(second)).toBe(kept);
      expect(pool.get(first)).not.toBe(removed);
    });

    it("destroys every proxy endpoint with an empty list", () => {
      const { pool } = setup();
      const a = stub(pool.get(first)).destroy;
      const b = stub(pool.get(second)).destroy;

      pool.retain([]);

      expect(a).toHaveBeenCalled();
      expect(b).toHaveBeenCalled();
    });
  });

  describe("countConnections", () => {
    it("sums sessions of all endpoints", () => {
      const { pool } = setup();
      vi.spyOn(pool.get(first), "countSessions").mockReturnValue(2);
      vi.spyOn(pool.get(second), "countSessions").mockReturnValue(1);
      vi.spyOn(pool.getDirect(6), "countSessions").mockReturnValue(4);

      expect(pool.countConnections()).toBe(7);
    });

    it("returns 0 without endpoints", () => {
      expect(setup().pool.countConnections()).toBe(0);
    });
  });
});
