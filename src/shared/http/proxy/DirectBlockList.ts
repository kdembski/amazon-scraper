import type { Route } from "@/shared/http/shared/types/http.types";

type BlockRule = {
  // Share of blocked responses that blocks a pair
  share: number;
  window: number;
  span: number;
  minResponses: number;
  blockTime: number;
};

type Responses = { all: number[]; blocked: number[] };

export class DirectBlockList {
  // "<route> <host>" pairs blocked by the host, until the given time
  private blocked = new Map<string, number>();
  // Times of the responses within window per pair: all and the blocked ones
  private responses = new Map<string, Responses>();
  private rule: BlockRule;

  constructor(rule: BlockRule) {
    this.rule = rule;
  }

  // Counts a response; blocks the pair for blockTime and returns true once the
  // responses within window reach back at least span, number at least
  // minResponses and share of them were blocked; responses of a blocked pair
  // are not counted
  record(route: Route, host: string, blocked: boolean) {
    if (this.isBlocked(route, host)) return false;

    const { share, window, span, minResponses, blockTime } = this.rule;
    const key = this.getKey(route, host);
    const now = Date.now();
    const responses = this.responses.get(key) ?? { all: [], blocked: [] };
    responses.all.push(now);
    if (blocked) responses.blocked.push(now);
    this.drop(responses, now - window);
    this.responses.set(key, responses);

    const { all } = responses;
    if (all.length < minResponses || now - all[0] < span) return false;
    if (responses.blocked.length < all.length * share) return false;

    this.responses.delete(key);
    this.blocked.set(key, now + blockTime);
    return true;
  }

  isBlocked(route: Route, host: string) {
    const key = this.getKey(route, host);
    const until = this.blocked.get(key);
    if (!until) return false;
    if (until > Date.now()) return true;

    this.blocked.delete(key);
    return false;
  }

  private getKey(route: Route, host: string) {
    return `${route} ${host}`;
  }

  private drop({ all, blocked }: Responses, before: number) {
    while (all.length && all[0] <= before) all.shift();
    while (blocked.length && blocked[0] <= before) blocked.shift();
  }
}
