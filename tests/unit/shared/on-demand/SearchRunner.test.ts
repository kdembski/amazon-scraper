import { describe, expect, it, vi } from "vitest";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { SearchOffer } from "@/shared/on-demand/on-demand.types";

const client = {} as OnDemandClient;
const offer = { name: "Transcend", price: 313.41 };

const setup = (...results: (SearchOffer[] | Error)[]) => {
  const pageScraper: SearchPageScraper = {
    execute: vi.fn(async () => {
      const result = results.shift() ?? [];
      if (result instanceof Error) throw result;
      return result;
    }),
  };
  return { pageScraper, runner: new SearchRunner(pageScraper) };
};

describe("SearchRunner", () => {
  it("returns the first query with offers", async () => {
    const { pageScraper, runner } = setup([], [offer], [offer]);

    expect(await runner.execute({ queries: ["a", "b", "c"] }, client)).toEqual({ offers: [offer] });
    expect(pageScraper.execute).toHaveBeenCalledTimes(2);
    expect(pageScraper.execute).toHaveBeenNthCalledWith(2, "b", client);
  });

  it("returns no offers when every query is empty", async () => {
    const { runner } = setup([], []);

    expect(await runner.execute({ queries: ["a", "b"] }, client)).toEqual({ offers: [] });
  });

  it("fails when a later query is blocked after an empty one", async () => {
    const { runner } = setup([], new OnDemandError("turnstile"));

    await expect(runner.execute({ queries: ["a", "b"] }, client)).rejects.toMatchObject({ code: "turnstile" });
  });

  it("keeps at most 10 offers", async () => {
    const { runner } = setup(Array.from({ length: 11 }, (_, i) => ({ name: `P${i}`, price: i })));

    expect((await runner.execute({ queries: ["a"] }, client)).offers).toHaveLength(10);
  });
});
