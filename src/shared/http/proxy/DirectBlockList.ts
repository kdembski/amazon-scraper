import type { Route } from "@/shared/http/http.types";

type Streak = { since: number; all: number; blocked: number };

export class DirectBlockList {
  // "<route> <host>" pairs blocked by the host, until the given time
  private blocked = new Map<string, number>();
  // Responses per pair since its first blocked one, while their blocked share holds
  private streaks = new Map<string, Streak>();

  constructor(
    private share: number,
    private hold: number,
    private blockTime: number
  ) {}

  // Counts a response; blocks the pair for blockTime and returns true once the
  // blocked share of responses since the first blocked one stayed at least
  // share for hold; a drop below it starts counting again
  record(route: Route, host: string, blocked: boolean) {
    const key = `${route} ${host}`;
    const now = Date.now();
    const streak = this.streaks.get(key);

    if (!streak) {
      if (blocked) this.streaks.set(key, { since: now, all: 1, blocked: 1 });
      return blocked && this.block(key, now, now);
    }

    streak.all++;
    if (blocked) streak.blocked++;

    if (streak.blocked < streak.all * this.share) {
      this.streaks.delete(key);
      return false;
    }

    return this.block(key, streak.since, now);
  }

  isBlocked(route: Route, host: string) {
    const key = `${route} ${host}`;
    const until = this.blocked.get(key);
    if (!until) return false;
    if (until > Date.now()) return true;

    this.blocked.delete(key);
    return false;
  }

  private block(key: string, since: number, now: number) {
    if (now - since < this.hold) return false;

    this.streaks.delete(key);
    this.blocked.set(key, now + this.blockTime);
    return true;
  }
}
