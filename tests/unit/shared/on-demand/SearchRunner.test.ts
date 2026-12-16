import { describe, expect, it, vi } from "vitest";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { SearchOffer } from "@/shared/on-demand/on-demand.types";

const client = {} as OnDemandClient;
const offer = { name: "Transcend", price: 313.41 };
const input = (...queries: string[]) => ({ searches: queries.map((query) => ({ query, requiredWords: [] })) });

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
  it("runs through a proxy unless direct", () => {
    const { pageScraper, runner } = setup();

    expect(runner.direct).toBe(false);
    expect(new SearchRunner(pageScraper, true).direct).toBe(true);
  });

  it("merges the offers of every query in order, without repeated names", async () => {
    const other = { name: "Lexar", price: 99 };
    const { pageScraper, runner } = setup([offer], [], [{ name: "TRANSCEND", price: 1 }, other]);

    expect(await runner.execute(input("a", "b", "c"), client)).toEqual({ offers: [offer, other] });
    expect(pageScraper.execute).toHaveBeenCalledTimes(3);
    expect(pageScraper.execute).toHaveBeenNthCalledWith(3, "c", client);
  });

  it("returns the offers found when a later query is blocked", async () => {
    const { runner } = setup([offer], new OnDemandError("turnstile"), [{ name: "Lexar", price: 99 }]);

    expect(await runner.execute(input("a", "b", "c"), client)).toEqual({ offers: [offer] });
  });

  it("returns no offers when every query is empty", async () => {
    const { runner } = setup([], []);

    expect(await runner.execute(input("a", "b"), client)).toEqual({ offers: [] });
  });

  it("fails when a later query is blocked after an empty one", async () => {
    const { runner } = setup([], new OnDemandError("turnstile"));

    await expect(runner.execute(input("a", "b"), client)).rejects.toMatchObject({ code: "turnstile" });
  });

  it("keeps only offers whose names contain every required word, ignoring case and diacritics", async () => {
    const matching = { name: "Łucznik Maszyna do szycia", price: 499 };
    const { runner } = setup([{ name: "Singer maszyna", price: 399 }, matching, { name: "Lucznik", price: 1 }]);

    expect(await runner.execute({ searches: [{ query: "a", requiredWords: ["lucznik", "MASZYNA"] }] }, client)).toEqual({
      offers: [matching],
    });
  });

  it("filters each query by its own required words", async () => {
    const lexar = { name: "Lexar karta SD", price: 99 };
    const { runner } = setup([offer, lexar], [{ name: "Kabel USB", price: 9 }, lexar]);
    const searches = [
      { query: "Transcend SDC500S", requiredWords: ["transcend"] },
      { query: "karta SD 128GB", requiredWords: ["kart"] },
    ];

    expect(await runner.execute({ searches }, client)).toEqual({ offers: [offer, lexar] });
  });

  it("keeps 10 matching offers of a query after dropping the others", async () => {
    const other = { name: "Other", price: 1 };
    const { runner } = setup([other, ...Array.from({ length: 10 }, (_, i) => ({ name: `Brand ${i}`, price: i }))]);

    expect((await runner.execute({ searches: [{ query: "a", requiredWords: ["brand"] }] }, client)).offers).toHaveLength(10);
  });

  it("keeps at most 10 offers of a query", async () => {
    const { runner } = setup(Array.from({ length: 11 }, (_, i) => ({ name: `P${i}`, price: i })));

    expect((await runner.execute(input("a"), client)).offers).toHaveLength(10);
  });
});
