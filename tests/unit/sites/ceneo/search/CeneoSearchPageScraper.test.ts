import { describe, expect, it, vi } from "vitest";
import { CeneoSearchPageScraper } from "@/sites/ceneo/search/CeneoSearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { PageResponse } from "@/shared/on-demand/on-demand.types";
import type { MetricsService } from "@/shared/metrics/MetricsService";

const results = '<div class="cat-prod-row" data-productminprice="313.41"><strong class="cat-prod-row__name">Transcend</strong></div>';
const notFound = '<div class="not-found"></div>';
const blockPage = '<input name="__RequestVerificationToken" value="t">';
const turnstile = '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>';

const page = (html: string, status = 200): PageResponse => ({ status, html });

const setup = (...gets: PageResponse[]) => {
  const client = {
    get: vi.fn(async () => gets.shift() ?? page(notFound)),
    post: vi.fn(async () => page("")),
  };
  const metrics = { increment: vi.fn() };
  const search = new CeneoSearchPageScraper(undefined, metrics as unknown as MetricsService, () => "h");
  return { search, client, metrics, run: (query = "Transcend SDC500S") => search.execute(query, client as unknown as OnDemandClient) };
};

describe("CeneoSearchPageScraper", () => {
  it("gets the search page of the query", async () => {
    const { client, run } = setup(page(results));

    expect(await run()).toEqual([{ name: "Transcend", price: 313.41 }]);
    expect(client.get).toHaveBeenCalledWith("https://www.ceneo.pl/;szukaj-Transcend+SDC500S", {
      referer: "https://www.ceneo.pl/",
    });
  });

  it("counts a page with offers as data and a not-found page as no_data", async () => {
    const { metrics, run } = setup(page(results), page(notFound));

    await run();
    await run();

    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "no_data" });
  });

  it("unlocks with the token and fetches again", async () => {
    const { client, metrics, run } = setup(page(blockPage), page(results));

    expect(await run()).toEqual([{ name: "Transcend", price: 313.41 }]);
    expect(client.post).toHaveBeenCalledWith(
      "https://www.ceneo.pl/Generate/F",
      { Hash: "h", __RequestVerificationToken: "t" },
      expect.objectContaining({
        "X-Requested-With": "XMLHttpRequest",
        Origin: "https://www.ceneo.pl",
        Referer: "https://www.ceneo.pl/",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "same-origin",
      })
    );
    expect(client.get).toHaveBeenCalledTimes(2);
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "ok" });
  });

  it("throws turnstile when the block page has no token", async () => {
    const { client, metrics, run } = setup(page(turnstile));

    await expect(run()).rejects.toMatchObject({ code: "turnstile" });
    expect(client.post).not.toHaveBeenCalled();
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "turnstile" });
  });

  it("throws blocked when still blocked after unlocking", async () => {
    const { metrics, run } = setup(page(blockPage), page(blockPage));

    await expect(run()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("throws blocked when the unlock post fails", async () => {
    const { client, metrics, run } = setup(page(blockPage));
    client.post.mockResolvedValueOnce(page("", 403));

    await expect(run()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("throws http_<status> for a non-2xx search page", async () => {
    const { run } = setup(page("", 503));

    await expect(run()).rejects.toMatchObject({ status: 503 });
  });
});
