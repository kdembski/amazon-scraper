import { describe, expect, it, vi } from "vitest";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { SearchSite } from "@/shared/interfaces/SearchSite";
import type { ProxySession } from "@/shared/on-demand/ProxySession";
import type { SearchOffer } from "@/shared/on-demand/on-demand.types";

const session = {} as ProxySession;
const offer = { name: "Transcend", price: 313.41 };

const setup = (...results: (SearchOffer[] | Error)[]) => {
  const site: SearchSite = {
    search: vi.fn(async () => {
      const result = results.shift() ?? [];
      if (result instanceof Error) throw result;
      return result;
    }),
  };
  return { site, runner: new SearchRunner(site) };
};

describe("SearchRunner", () => {
  it("returns the first query with offers", async () => {
    const { site, runner } = setup([], [offer], [offer]);

    expect(await runner.run({ queries: ["a", "b", "c"] }, session)).toEqual({ offers: [offer] });
    expect(site.search).toHaveBeenCalledTimes(2);
    expect(site.search).toHaveBeenNthCalledWith(2, "b", session);
  });

  it("returns no offers when every query is empty", async () => {
    const { runner } = setup([], []);

    expect(await runner.run({ queries: ["a", "b"] }, session)).toEqual({ offers: [] });
  });

  it("fails when a later query is blocked after an empty one", async () => {
    const { runner } = setup([], new OnDemandError("turnstile"));

    await expect(runner.run({ queries: ["a", "b"] }, session)).rejects.toMatchObject({ code: "turnstile" });
  });

  it("keeps at most 10 offers", async () => {
    const { runner } = setup(Array.from({ length: 11 }, (_, i) => ({ name: `P${i}`, price: i })));

    expect((await runner.run({ queries: ["a"] }, session)).offers).toHaveLength(10);
  });
});
