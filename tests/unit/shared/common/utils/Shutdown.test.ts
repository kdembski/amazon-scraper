import { describe, expect, it, vi } from "vitest";
import { Shutdown } from "@/shared/common/utils/Shutdown";

describe("Shutdown", () => {
  it("is a singleton", () => {
    expect(Shutdown.getInstance()).toBe(Shutdown.getInstance());
  });

  it("starts, then waits for every task, also when one fails", async () => {
    const shutdown = new Shutdown();
    let finish!: () => void;
    const done = vi.fn();
    shutdown.add(() => {
      throw new Error("failed");
    });
    shutdown.add(() => new Promise<void>((resolve) => (finish = resolve)));
    expect(shutdown.isStarted).toBe(false);

    const run = shutdown.run().then(done);
    expect(shutdown.isStarted).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).not.toHaveBeenCalled();

    finish();
    await run;
    expect(done).toHaveBeenCalled();
  });
});
