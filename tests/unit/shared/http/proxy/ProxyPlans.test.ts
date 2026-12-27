import { describe, expect, it } from "vitest";
import { ProxyPlans } from "@/shared/http/proxy/ProxyPlans";

const sequence = (...values: number[]) => () => values.shift() ?? 0;

const plans = [
  { urls: ["http://a", "http://b"], weight: 3 },
  { urls: [], weight: 100 },
  { urls: ["http://c"], weight: 1 },
];

const setup = (...random: number[]) => {
  const proxyPlans = new ProxyPlans(sequence(...random));
  proxyPlans.set(plans);
  return proxyPlans;
};

describe("ProxyPlans", () => {
  it.each([
    [0, 0, "http://a"],
    [0.74, 0.5, "http://b"],
    [0.75, 0, "http://c"],
  ])("picks by weight %s and url %s", (weight, url, expected) => {
    expect(setup(weight, url).pick()).toBe(expected);
  });

  it("picks any plan when all weights are 0", () => {
    const proxyPlans = new ProxyPlans(sequence(0.5, 0.5, 0));
    proxyPlans.set(plans.map((plan) => ({ ...plan, weight: 0 })));

    expect(proxyPlans.pick()).toBe("http://c");
  });

  it("throws ERR_NO_PROXY without proxies", () => {
    expect(() => new ProxyPlans().pick()).toThrow(expect.objectContaining({ code: "ERR_NO_PROXY" }));
  });

  it("lists the urls and describes the plans that have any", () => {
    expect(setup().urls).toEqual(["http://a", "http://b", "http://c"]);
    expect(setup().describe()).toBe("2 75%, 1 25%");
  });
});
