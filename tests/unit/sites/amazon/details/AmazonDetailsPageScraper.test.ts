import { afterEach, describe, expect, it, vi } from "vitest";
import { AmazonDetailsPageScraper, MAX_PAGE_FETCHES } from "@/sites/amazon/details/AmazonDetailsPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { PageResponse } from "@/shared/on-demand/types/on-demand.types";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";
import { captchaPage, interstitialPage } from "@@tests/support/html";

const product =
  '<span id="productTitle">Transcend</span><div id="prodDetails"><table><tr><th>Typ</th><td>MLC</td></tr></table></div>';
const summary = '<span id="productTitle">Transcend</span><div id="feature-bullets"><li>MLC</li></div>';
const truncated = (...rows: string[]) =>
  `<span id="productTitle">T</span><div id="productOverview_feature_div"><table>${rows.map((value) => `<tr><td>Kolor</td><td>${value}</td></tr>`).join("")}</table></div>`;
const twister = `{"Value":{"content":{"detailBullets_feature_div":"<li>Producent : Transcend</li>"}}}`;
const captchaWithKeywords = `<form method="get" action="/errors/validateCaptcha"><input type="hidden" name="amzn" value="x" /><input name="field-keywords" value="ABC" /></form>`;
const input = { asin: "B07CZC6XHS", tld: "pl" };
const productUrl = "https://www.amazon.pl/gp/aw/d/B07CZC6XHS";
const twisterUrl =
  "https://www.amazon.pl/gp/twister/ajaxv2?asinList=B07CZC6XHS&id=B07CZC6XHS&parentAsin=B07CZC6XHS&mType=full&json=1&isUDPFlag=1&dpxAjaxFlag=1&isFlushing=2&psc=1";

const output = (other: string) => ({
  brand: null,
  model: null,
  quantity: null,
  used: false,
  color: null,
  size: null,
  weight: null,
  capacity: null,
  gtin: null,
  other,
});

const page = (html: string, status = 200): PageResponse => ({ status, html });
const noTwister = page("", 404);

const setup = (...gets: PageResponse[]) => {
  const client = { get: vi.fn(async () => gets.shift() ?? page(product)), signal: new AbortController().signal };
  const metrics = { increment: vi.fn() };
  // New clients share the queue of answers, so the calls stay in one order
  const createClient = vi.fn((_signal?: AbortSignal) => client as unknown as OnDemandClient);
  const runner = new AmazonDetailsPageScraper(undefined, undefined, undefined, new OnDemandPageReporter(metrics as unknown as MetricsService), createClient);
  return { client, metrics, createClient, run: () => runner.execute(input, client as unknown as OnDemandClient) };
};

describe("AmazonDetailsPageScraper", () => {
  afterEach(() => vi.restoreAllMocks());

  it("runs direct", () => {
    expect(new AmazonDetailsPageScraper().direct).toBe(true);
  });

  it("returns the twister details without fetching the product page", async () => {
    const { client, metrics, run } = setup(page(twister));

    expect(await run()).toEqual(output("Producent: Transcend"));
    expect(client.get).toHaveBeenCalledTimes(1);
    expect(client.get).toHaveBeenCalledWith(twisterUrl, { referer: productUrl });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
  });

  it("falls back to the product page when twister answers 404", async () => {
    const { client, run } = setup(noTwister, page(product));

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenNthCalledWith(2, productUrl, { referer: "https://www.amazon.pl/" });
  });

  it("falls back to the product page when the twister answer has no facts", async () => {
    const { client, run } = setup(page("<html></html>"), page(product));

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenCalledTimes(2);
  });

  it("throws http_<status> for another twister error status", async () => {
    const { client, run } = setup(page("", 503));

    await expect(run()).rejects.toMatchObject({ status: 503 });
    expect(client.get).toHaveBeenCalledTimes(1);
  });

  it("skips twister on a retry once the product page was tried", async () => {
    const { client, run } = setup(noTwister, page("", 503), page(product));

    await expect(run()).rejects.toMatchObject({ status: 503 });
    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get.mock.calls.map(([url]: unknown[]) => url)).toEqual([twisterUrl, productUrl, productUrl]);
  });

  it("asks twister again on a retry after a twister error", async () => {
    const { client, run } = setup(page("", 503), page(twister));

    await expect(run()).rejects.toMatchObject({ status: 503 });
    expect(await run()).toEqual(output("Producent: Transcend"));
    expect(client.get.mock.calls.map(([url]: unknown[]) => url)).toEqual([twisterUrl, twisterUrl]);
  });

  it("fetches the product page again in a new client until it carries facts", async () => {
    const { client, createClient, run } = setup(noTwister, page(summary), page(product));

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenCalledTimes(3);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  it("returns the richest page after the last fetch without facts", async () => {
    const short = '<span id="productTitle">T</span>';
    const pages = Array.from({ length: MAX_PAGE_FETCHES }, (_, i) => page(i === 1 ? summary : short));
    const { client, createClient, run } = setup(noTwister, ...pages);

    expect(await run()).toEqual(output("MLC"));
    expect(client.get).toHaveBeenCalledTimes(1 + MAX_PAGE_FETCHES);
    expect(createClient).toHaveBeenCalledTimes(MAX_PAGE_FETCHES - 1);
  });

  it("returns the twister details also when they come from the summary only", async () => {
    const { client, run } = setup(
      page(`{"Value":{"content":{"productOverview_feature_div":"<table><tr><td>Typ</td><td>MLC</td></tr></table>"}}}`)
    );

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenCalledTimes(1);
  });

  it("fetches a truncated page again until it carries the full details", async () => {
    const { client, createClient, run } = setup(noTwister, page(truncated("a")), page(truncated("a")), page(product));

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenCalledTimes(4);
    expect(createClient).toHaveBeenCalledTimes(2);
  });

  it("returns the truncated page with the most facts after the last fetch", async () => {
    const longTexts = `<span id="productTitle">T</span><div id="feature-bullets"><li>${"x".repeat(100)}</li></div>`;
    const pages = [truncated("a"), longTexts, truncated("b", "c"), truncated("d"), longTexts, longTexts];
    const { client, run } = setup(noTwister, ...pages.map((html) => page(html)));

    expect((await run()).color).toBe("b");
    expect(client.get).toHaveBeenCalledTimes(1 + MAX_PAGE_FETCHES);
  });

  it("keeps the truncated page when a further fetch answers 404", async () => {
    const { run } = setup(noTwister, page(truncated("a")), page("", 404));

    expect((await run()).color).toBe("a");
  });

  it("starts no further fetch after the time for them", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    const { client, run } = setup(noTwister, page(truncated("a")), page(product));

    expect((await run()).color).toBe("a");
    expect(client.get).toHaveBeenCalledTimes(2);
  });

  it("ends a further fetch in progress when the time for them passes", async () => {
    const time = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(time.signal);
    const { createClient, run } = setup(noTwister, page(truncated("a")));
    createClient.mockImplementation((signal) => {
      const get = () => {
        return new Promise((_, reject) => {
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
          time.abort();
        });
      };
      return { get, signal } as unknown as OnDemandClient;
    });

    expect((await run()).color).toBe("a");
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it("keeps the page when a further fetch fails", async () => {
    const { client, run } = setup(noTwister, page(summary), page("", 503), page(product));

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenCalledTimes(4);
  });

  it("returns the first page when every further fetch fails", async () => {
    const failures = Array.from({ length: MAX_PAGE_FETCHES - 1 }, (_, i) => {
      return i % 2 ? page("<div>Przepraszamy</div>") : page("", 503);
    });
    const { run } = setup(noTwister, page(summary), ...failures);

    expect(await run()).toEqual(output("MLC"));
  });

  it("returns empty attributes for a 404", async () => {
    const { metrics, run } = setup(noTwister, page("", 404));

    expect(await run()).toEqual(output(""));
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "no_data" });
  });

  it("throws http_<status> for another error status", async () => {
    const { run } = setup(noTwister, page("", 503));

    await expect(run()).rejects.toMatchObject({ status: 503 });
  });

  it("takes the product page the unlock redirects to", async () => {
    const { client, metrics, run } = setup(noTwister, page(captchaPage), page(product));

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenCalledTimes(3);
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "ok" });
  });

  it("solves the validateCaptcha form and fetches again", async () => {
    const { client, metrics, run } = setup(noTwister, page(captchaWithKeywords), page(""), page(product));

    expect(await run()).toEqual(output("Typ: MLC"));
    expect(client.get).toHaveBeenNthCalledWith(
      3,
      "https://www.amazon.pl/errors/validateCaptcha?amzn=x&field-keywords=ABC",
      { referer: productUrl }
    );
    expect(client.get).toHaveBeenNthCalledWith(4, productUrl, { referer: "https://www.amazon.pl/" });
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "ok" });
  });

  it("throws captcha when the captcha comes back after unlocking", async () => {
    const { client, metrics, run } = setup(noTwister, page(captchaPage), page(""), page(captchaPage));

    await expect(run()).rejects.toMatchObject({ code: "captcha" });
    expect(client.get).toHaveBeenCalledTimes(4);
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("throws captcha when the unlock answer is an error", async () => {
    const { client, metrics, run } = setup(noTwister, page(captchaPage), page("", 403));

    await expect(run()).rejects.toMatchObject({ code: "captcha" });
    expect(client.get).toHaveBeenCalledTimes(3);
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("throws captcha for the bm-verify interstitial without unlocking", async () => {
    const { client, metrics, run } = setup(noTwister, page(interstitialPage));

    await expect(run()).rejects.toMatchObject({ code: "captcha" });
    expect(client.get).toHaveBeenCalledTimes(2);
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "captcha" });
    expect(metrics.increment).not.toHaveBeenCalledWith("unlocks", expect.anything());
  });

  it("throws blocked for a 200 page that is not a product page", async () => {
    const { metrics, run } = setup(noTwister, page("<div>Przepraszamy</div>"));

    await expect(run()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "blocked" });
  });
});
