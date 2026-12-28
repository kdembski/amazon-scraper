import { describe, expect, it, vi } from "vitest";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { SearchPageScraperI } from "@/shared/on-demand/interfaces/SearchPageScraperI";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { FoundProduct, ProductOffer } from "@/shared/on-demand/types/on-demand.types";

const client = {} as OnDemandClient;
const product = (name: string): FoundProduct => ({ name, url: `/${name}` });
const shopOffer = { price: 10, marketplace: "empik", url: "/shop" };
const offer = (name: string) => ({ name, ...shopOffer });
const input = { query: "Tefal PF6118" };

const setup = (result: FoundProduct[] | Error) => {
  const getOffer = vi.fn(async (_url: string, _client: OnDemandClient, _signal: AbortSignal): Promise<ProductOffer | undefined> => shopOffer);
  const pageScraper: SearchPageScraperI = {
    getOffer,
    search: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
  };
  return { pageScraper, getOffer, runner: new SearchRunner(pageScraper) };
};

describe("SearchRunner", () => {
  it("reads the offer of every product found for the query, without a limit", async () => {
    const names = Array.from({ length: 30 }, (_, i) => `P${i}`);
    const { pageScraper, getOffer, runner } = setup(names.map(product));

    expect(await runner.execute(input, client)).toEqual({ offers: names.map(offer) });
    expect(pageScraper.search).toHaveBeenCalledWith("Tefal PF6118", client);
    expect(getOffer).toHaveBeenCalledTimes(30);
    expect(getOffer).toHaveBeenCalledWith("/P0", client, expect.any(AbortSignal));
  });

  it("keeps products with repeated names", async () => {
    const { runner } = setup([product("Tefal"), product("TEFAL")]);

    expect(await runner.execute(input, client)).toEqual({ offers: [offer("Tefal"), offer("TEFAL")] });
  });

  it("uses the product's own offer without fetching its page", async () => {
    const own = { price: 99, marketplace: "allegro", url: "https://allegro.pl/oferta/1" };
    const { getOffer, runner } = setup([{ name: "Bosch", url: own.url, offer: own }]);

    expect(await runner.execute(input, client)).toEqual({ offers: [{ name: "Bosch", ...own }] });
    expect(getOffer).not.toHaveBeenCalled();
  });

  it("sends the image of the product with its offer", async () => {
    const { runner } = setup([{ ...product("a"), image: "https://img/a.jpg" }]);

    expect(await runner.execute(input, client)).toEqual({ offers: [{ ...offer("a"), image: "https://img/a.jpg" }] });
  });

  it("passes its maxAttempts on", () => {
    const { pageScraper, runner } = setup([]);

    expect(runner.maxAttempts).toBeUndefined();
    expect(new SearchRunner(pageScraper, true, 1).maxAttempts).toBe(1);
  });

  it("runs through a proxy unless direct", () => {
    const { pageScraper, runner } = setup([]);

    expect(runner.direct).toBe(false);
    expect(new SearchRunner(pageScraper, true).direct).toBe(true);
  });

  it("returns no offers when the query finds nothing", async () => {
    const { runner } = setup([]);

    expect(await runner.execute(input, client)).toEqual({ offers: [] });
  });

  it("fails when the query is blocked", async () => {
    const { runner } = setup(new OnDemandError("turnstile"));

    await expect(runner.execute(input, client)).rejects.toMatchObject({ code: "turnstile" });
  });

  it("drops products without a wanted offer or with a failed page", async () => {
    const { getOffer, runner } = setup([product("Amazon only"), product("Failed"), product("Lexar")]);
    getOffer.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new OnDemandError("blocked"));

    expect(await runner.execute(input, client)).toEqual({ offers: [offer("Lexar")] });
  });

  it("returns no offers when no product has a wanted one", async () => {
    const { getOffer, runner } = setup([product("Amazon only")]);
    getOffer.mockResolvedValueOnce(undefined);

    expect(await runner.execute(input, client)).toEqual({ offers: [] });
  });

  it("fails when no offer is left and a product page failed", async () => {
    const { getOffer, runner } = setup([product("A"), product("B")]);
    getOffer.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new OnDemandError("blocked"));

    await expect(runner.execute(input, client)).rejects.toMatchObject({ code: "blocked" });
  });

  it("drops a product whose page takes too long", async () => {
    const abort = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(abort.signal);
    const { getOffer, runner } = setup([product("Slow"), product("Lexar")]);
    getOffer.mockReturnValueOnce(new Promise(() => {}));

    const result = runner.execute(input, client);
    await vi.waitFor(() => expect(getOffer).toHaveBeenCalledTimes(2));
    abort.abort();
    expect(getOffer.mock.calls[0][2].aborted).toBe(true);

    expect(await result).toEqual({ offers: [offer("Lexar")] });
  });
});
