import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DirectBlockList } from "@/shared/http/proxy/DirectBlockList";

const de = "www.amazon.de";
const MINUTE = 60 * 1000;

const record = (list: DirectBlockList, ok: number, blocked: number, route: "direct4" | "direct6" = "direct6") => {
  const results: boolean[] = [];
  for (let i = 0; i < blocked; i++) results.push(list.record(route, de, true));
  for (let i = 0; i < ok; i++) results.push(list.record(route, de, false));
  return results;
};

const setup = () => new DirectBlockList(0.2, MINUTE, 2 * MINUTE);

describe("DirectBlockList", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("blocks a route for one host once the share held for the hold time", () => {
    const list = setup();
    record(list, 4, 1);

    vi.advanceTimersByTime(MINUTE - 1);
    expect(list.record("direct6", de, true)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(list.record("direct6", de, true)).toBe(true);

    expect(list.isBlocked("direct6", de)).toBe(true);
    expect(list.isBlocked("direct4", de)).toBe(false);
    expect(list.isBlocked("direct6", "www.amazon.fr")).toBe(false);
  });

  it("blocks for the block time", () => {
    const list = setup();
    record(list, 0, 1);
    vi.advanceTimersByTime(MINUTE);
    list.record("direct6", de, true);

    vi.advanceTimersByTime(2 * MINUTE - 1);
    expect(list.isBlocked("direct6", de)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(list.isBlocked("direct6", de)).toBe(false);
  });

  it("does not start counting on ok responses", () => {
    const list = setup();
    record(list, 10, 0);

    vi.advanceTimersByTime(MINUTE);

    expect(list.record("direct6", de, true)).toBe(false);
    expect(list.isBlocked("direct6", de)).toBe(false);
  });

  it("starts again when the share drops below the threshold", () => {
    const list = setup();
    record(list, 4, 1);
    vi.advanceTimersByTime(MINUTE / 2);
    list.record("direct6", de, false);

    vi.advanceTimersByTime(MINUTE / 2);
    expect(list.record("direct6", de, true)).toBe(false);

    vi.advanceTimersByTime(MINUTE);
    expect(list.record("direct6", de, true)).toBe(true);
  });

  it("starts counting again after a block", () => {
    const list = setup();
    record(list, 0, 1);
    vi.advanceTimersByTime(MINUTE);
    list.record("direct6", de, true);

    vi.advanceTimersByTime(MINUTE / 2);
    expect(list.record("direct6", de, true)).toBe(false);
    vi.advanceTimersByTime(MINUTE);
    expect(list.record("direct6", de, true)).toBe(true);
  });

  it("blocks on a single response with no hold time", () => {
    const list = new DirectBlockList(0.95, 0, MINUTE);

    expect(list.record("direct4", de, true)).toBe(true);
  });
});
