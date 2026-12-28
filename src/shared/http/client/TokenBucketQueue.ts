import { MetricsService } from "@/shared/metrics/MetricsService";

type Entry = { callback: () => Promise<void>; isCancelled?: () => boolean };

export class TokenBucketQueue {
  private static instance: TokenBucketQueue;
  private queue: Entry[] = [];
  pending = 0;
  private tokens;
  private lastRefill = Date.now();
  concurrency: number;
  rps: number;

  constructor(concurrency = 10, rps = 0, metricsService = MetricsService.getInstance()) {
    this.concurrency = concurrency;
    this.rps = rps;
    this.tokens = rps;
    metricsService.gauge("pending", () => this.pending);
    metricsService.gauge("queue_length", () => this.queue.length);
  }

  get length() {
    return this.queue.length;
  }

  public static getInstance(): TokenBucketQueue {
    if (!TokenBucketQueue.instance) {
      TokenBucketQueue.instance = new TokenBucketQueue();
    }

    return TokenBucketQueue.instance;
  }

  start() {
    setTimeout(() => {
      for (let i = 0; i < 10 && this.queue.length && this.canStart(); i++) {
        this.next();
      }
      this.start();
    }, 1);
  }

  setRps(rps: number) {
    this.rps = rps;
    this.tokens = Math.min(this.tokens, rps);
    this.lastRefill = Date.now();
  }

  // A request cancelled while queued still runs its callback, but spends no token
  async request(callback: Entry["callback"], isCancelled?: Entry["isCancelled"]) {
    const entry = { callback, isCancelled };
    if (!this.canStart()) {
      this.queue.push(entry);
      return;
    }

    return this.run(entry);
  }

  private async next() {
    if (!this.queue.length || !this.canStart()) return;
    const next = this.queue.shift()!;

    await this.run(next).catch((e) => console.error(e));
  }

  private async run({ callback, isCancelled }: Entry) {
    if (this.rps && !isCancelled?.()) this.tokens--;

    this.pending++;
    try {
      return await callback();
    } finally {
      this.pending--;
      this.next();
    }
  }

  private canStart() {
    if (this.pending >= this.concurrency) return false;
    if (!this.rps) return true;

    this.refillTokens();
    return this.tokens >= 1;
  }

  // Token bucket holding at most one second worth of requests
  private refillTokens() {
    const now = Date.now();
    const refill = ((now - this.lastRefill) * this.rps) / 1000;

    this.tokens = Math.min(this.rps, this.tokens + refill);
    this.lastRefill = now;
  }
}
