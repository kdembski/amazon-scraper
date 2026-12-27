import { describe, expect, it, vi } from "vitest";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";

const setup = () => {
  const increment = vi.fn();
  return { increment, reporter: new OnDemandPageReporter({ increment } as unknown as MetricsService) };
};

describe("OnDemandPageReporter", () => {
  it("counts a response and an unlock", () => {
    const { increment, reporter } = setup();

    reporter.countResponse("data");
    reporter.countUnlock("failed");

    expect(increment.mock.calls).toEqual([
      ["responses", { outcome: "data" }],
      ["unlocks", { outcome: "failed" }],
    ]);
  });

  it.each([
    [[{ name: "Lexar", url: "https://shop.example/1" }], "data"],
    [[], "no_data"],
  ])("returns the counted products", (products, outcome) => {
    const { increment, reporter } = setup();

    expect(reporter.countProducts(products)).toBe(products);
    expect(increment).toHaveBeenCalledWith("responses", { outcome });
  });

  it("counts a failure and throws its code", () => {
    const { increment, reporter } = setup();

    expect(() => reporter.fail("captcha")).toThrow(new OnDemandError("captcha"));
    expect(increment).toHaveBeenCalledWith("responses", { outcome: "captcha" });
  });
});
