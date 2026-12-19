import { describe, expect, it, vi } from "vitest";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { FoundProduct, ProductOffer } from "@/shared/on-demand/on-demand.types";

const client = {} as OnDemandClient;
const product = (name: string): FoundProduct => ({ name, url: `/${name}` });
const shopOffer = { price: 10, marketplace: "empik", url: "/shop" };
const offer = (name: string) => ({ name, ...shopOffer });
const input = (...queries: string[]) => ({ searches: queries.map((query) => ({ query, requiredWords: [] })) });

const setup = (...results: (FoundProduct[] | Error)[]) => {
  const getOffer = vi.fn(async (_url: string): Promise<ProductOffer | undefined> => shopOffer);
  const pageScraper: SearchPageScraper = {
    getOffer,
    search: vi.fn(async () => {
      const result = results.shift() ?? [];
      if (result instanceof Error) throw result;
      return result;
    }),
  };
  return { pageScraper, getOffer, runner: new SearchRunner(pageScraper) };
};

describe("SearchRunner", () => {
  it("uses the product's own offer without fetching its page", async () => {
    const own = { price: 99, marketplace: "allegro", url: "https://allegro.pl/oferta/1" };
    const { getOffer, runner } = setup([{ name: "Bosch", url: own.url, offer: own }]);

    expect(await runner.execute(input("a"), client)).toEqual({ offers: [{ name: "Bosch", ...own }] });
    expect(getOffer).not.toHaveBeenCalled();
  });

  it("sends the image of the product with its offer", async () => {
    const { runner } = setup([{ ...product("a"), image: "https://img/a.jpg" }]);

    expect(await runner.execute(input("a"), client)).toEqual({ offers: [{ ...offer("a"), image: "https://img/a.jpg" }] });
  });

  it("passes its maxAttempts on", () => {
    const { pageScraper, runner } = setup();

    expect(runner.maxAttempts).toBeUndefined();
    expect(new SearchRunner(pageScraper, true, 1).maxAttempts).toBe(1);
  });

  it("runs through a proxy unless direct", () => {
    const { pageScraper, runner } = setup();

    expect(runner.direct).toBe(false);
    expect(new SearchRunner(pageScraper, true).direct).toBe(true);
  });

  it("merges the products of every query in order, without repeated names", async () => {
    const { pageScraper, getOffer, runner } = setup([product("Transcend")], [], [product("TRANSCEND"), product("Lexar")]);

    expect(await runner.execute(input("a", "b", "c"), client)).toEqual({
      offers: [offer("Transcend"), offer("Lexar")],
    });
    expect(getOffer.mock.calls).toEqual([["/Transcend", client], ["/Lexar", client]]);
    expect(pageScraper.search).toHaveBeenCalledTimes(3);
    expect(pageScraper.search).toHaveBeenNthCalledWith(3, "c", client);
  });

  it("returns the offers found when a later query is blocked", async () => {
    const { runner } = setup([product("Transcend")], new OnDemandError("turnstile"), [product("Lexar")]);

    expect(await runner.execute(input("a", "b", "c"), client)).toEqual({ offers: [offer("Transcend")] });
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
    const { getOffer, runner } = setup([product("Singer maszyna"), product("Łucznik Maszyna do szycia"), product("Lucznik")]);

    expect(await runner.execute({ searches: [{ query: "a", requiredWords: ["lucznik", "MASZYNA"] }] }, client)).toEqual({
      offers: [offer("Łucznik Maszyna do szycia")],
    });
    expect(getOffer).toHaveBeenCalledTimes(1);
  });

  it("ignores spaces and punctuation in names and required words", async () => {
    const names = ["Sony WH1000XM5 Biały", "Sony WH-1000 XM5", "Sony WH-1000XM4"];
    const { runner } = setup(names.map(product), [product("De'Longhi Ecam 22.110B")]);
    const searches = [
      { query: "a", requiredWords: ["sony", "WH-1000XM5"] },
      { query: "b", requiredWords: ["delonghi", "ECAM22.110.B"] },
    ];

    expect((await runner.execute({ searches }, client)).offers.map(({ name }) => name)).toEqual([
      names[0],
      names[1],
      "De'Longhi Ecam 22.110B",
    ]);
  });

  it("drops products with an excluded word before their pages are read", async () => {
    const names = ["Sony XM5", "Etui na Sony XM5", "Nauszniki Sony XM5", "Zestaw naprawczy Sony XM5", "Zestaw Sony XM5", "Sony XM5 Retuit"];
    const { getOffer, runner } = setup(names.map(product));
    const searches = [{ query: "a", requiredWords: ["sony"], excludedWords: ["etui", "nauszn", "zestaw naprawcz", "", "-"] }];

    expect((await runner.execute({ searches }, client)).offers.map(({ name }) => name)).toEqual([
      "Sony XM5",
      "Zestaw Sony XM5",
      "Sony XM5 Retuit",
    ]);
    expect(getOffer).toHaveBeenCalledTimes(3);
  });

  it("filters each query by its own required words", async () => {
    const lexar = product("Lexar karta SD");
    const { runner } = setup([product("Transcend"), lexar], [product("Kabel USB"), lexar]);
    const searches = [
      { query: "Transcend SDC500S", requiredWords: ["transcend"] },
      { query: "karta SD 128GB", requiredWords: ["kart"] },
    ];

    expect(await runner.execute({ searches }, client)).toEqual({
      offers: [offer("Transcend"), offer("Lexar karta SD")],
    });
  });

  it("keeps 10 matching offers of a query after dropping the others", async () => {
    const { runner } = setup([product("Other"), ...Array.from({ length: 10 }, (_, i) => product(`Brand ${i}`))]);

    expect((await runner.execute({ searches: [{ query: "a", requiredWords: ["brand"] }] }, client)).offers).toHaveLength(10);
  });

  it("keeps at most 10 offers of a query", async () => {
    const { runner } = setup(Array.from({ length: 11 }, (_, i) => product(`P${i}`)));

    expect((await runner.execute(input("a"), client)).offers).toHaveLength(10);
  });

  it("drops products without a wanted offer or with a failed page", async () => {
    const { getOffer, runner } = setup([{ ...product("Amazon only"), offers: 1 }, product("Failed"), { ...product("Lexar"), offers: 4 }]);
    getOffer.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new OnDemandError("blocked"));

    expect(await runner.execute(input("a"), client)).toEqual({ offers: [{ ...offer("Lexar"), offers: 4 }] });
  });

  it("returns no offers when no product has a wanted one", async () => {
    const { getOffer, runner } = setup([product("Amazon only")]);
    getOffer.mockResolvedValueOnce(undefined);

    expect(await runner.execute(input("a"), client)).toEqual({ offers: [] });
  });

  it("fails when no offer is left and a product page or a query failed", async () => {
    const page = setup([product("A"), product("B")]);
    page.getOffer.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new OnDemandError("blocked"));
    const query = setup([product("A")], new OnDemandError("turnstile"));
    query.getOffer.mockResolvedValueOnce(undefined);

    await expect(page.runner.execute(input("a"), client)).rejects.toMatchObject({ code: "blocked" });
    await expect(query.runner.execute(input("a", "b"), client)).rejects.toMatchObject({ code: "turnstile" });
  });

  it("drops a product whose page takes too long", async () => {
    const abort = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(abort.signal);
    const { getOffer, runner } = setup([product("Slow"), product("Lexar")]);
    getOffer.mockReturnValueOnce(new Promise(() => {}));

    const result = runner.execute(input("a"), client);
    await vi.waitFor(() => expect(getOffer).toHaveBeenCalledTimes(2));
    abort.abort();

    expect(await result).toEqual({ offers: [offer("Lexar")] });
  });
});
