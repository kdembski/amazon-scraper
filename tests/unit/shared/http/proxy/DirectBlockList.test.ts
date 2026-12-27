import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DirectBlockList } from "@/shared/http/proxy/DirectBlockList";

const de = "www.amazon.de";
const SECOND = 1000;
const MINUTE = 60 * SECOND;

const record = (list: DirectBlockList, ok: number, blocked: number, route: "direct4" | "direct6" = "direct6") => {
  const results: boolean[] = [];
  for (let i = 0; i < ok; i++) results.push(list.record(route, de, false));
  for (let i = 0; i < blocked; i++) results.push(list.record(route, de, true));
  return results;
};

const setup = () =>
  new DirectBlockList({
    share: 0.2,
    window: MINUTE,
    span: 10 * SECOND,
    minResponses: 10,
    blockTime: 2 * MINUTE,
  });

// Records a blocked response, waits span, then the rest; returns the last result
const spanned = (list: DirectBlockList, ok: number, blocked: number) => {
  list.record("direct6", de, true);
  vi.advanceTimersByTime(10 * SECOND);
  return record(list, ok, blocked - 1).at(-1);
};

describe("DirectBlockList", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("blocks a route for one host once the responses span the min time with the blocked share", () => {
    const list = setup();

    expect(spanned(list, 8, 2)).toBe(true);

    expect(list.isBlocked("direct6", de)).toBe(true);
    expect(list.isBlocked("direct4", de)).toBe(false);
    expect(list.isBlocked("direct6", "www.amazon.fr")).toBe(false);
  });

  it("does not block before the responses span the min time", () => {
    const list = setup();

    expect(record(list, 0, 100)).not.toContain(true);

    vi.advanceTimersByTime(10 * SECOND);
    expect(list.record("direct6", de, true)).toBe(true);
  });

  it("does not block on fewer than the min responses", () => {
    const list = setup();

    expect(spanned(list, 0, 9)).toBe(false);
    expect(list.record("direct6", de, true)).toBe(true);
  });

  it("does not block below the blocked share", () => {
    const list = setup();

    expect(spanned(list, 9, 2)).toBe(false);
    expect(list.isBlocked("direct6", de)).toBe(false);
  });

  it("does not count responses older than the window", () => {
    const list = setup();
    record(list, 0, 9);

    vi.advanceTimersByTime(MINUTE);
    list.record("direct6", de, true);
    vi.advanceTimersByTime(10 * SECOND);

    expect(list.record("direct6", de, true)).toBe(false);
  });

  it("blocks for the block time", () => {
    const list = setup();
    spanned(list, 0, 10);

    vi.advanceTimersByTime(2 * MINUTE - 1);
    expect(list.isBlocked("direct6", de)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(list.isBlocked("direct6", de)).toBe(false);
  });

  it("ignores responses while blocked and starts counting again after a block", () => {
    const list = setup();
    spanned(list, 0, 10);
    expect(record(list, 0, 20)).not.toContain(true);

    vi.advanceTimersByTime(2 * MINUTE);

    expect(record(list, 0, 20)).not.toContain(true);
    vi.advanceTimersByTime(10 * SECOND);
    expect(list.record("direct6", de, true)).toBe(true);
  });
});
