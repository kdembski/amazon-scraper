import { vi } from "vitest";

type FakeCronJob = {
  cronTime: string;
  onTick: () => unknown;
  start: ReturnType<typeof vi.fn>;
};

// Every CronJob created while the module is mocked, in creation order
export const cronJobs: FakeCronJob[] = [];

// Usage: vi.mock("cron", async () => (await import("@@tests/support/cron")).cronModule);
export const cronModule = {
  CronJob: class {
    start = vi.fn();
    cronTime: string;
    onTick: () => unknown;

    constructor(cronTime: string, onTick: () => unknown) {
      this.cronTime = cronTime;
      this.onTick = onTick;
      cronJobs.push(this);
    }
  },
};
