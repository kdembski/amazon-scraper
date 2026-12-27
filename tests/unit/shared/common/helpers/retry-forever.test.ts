import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryForever } from "@/shared/common/helpers/retry-forever";

describe("retryForever", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("logs each failure and retries until it succeeds", async () => {
    const execute = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("first"))
      .mockRejectedValueOnce(new Error("second"))
      .mockResolvedValue("done");

    const result = retryForever(execute, "load failed");
    await vi.runAllTimersAsync();

    expect(await result).toBe("done");
    expect(execute).toHaveBeenCalledTimes(3);
    expect(console.error).toHaveBeenNthCalledWith(1, "load failed", "first");
    expect(console.error).toHaveBeenNthCalledWith(2, "load failed", "second");
  });
});
