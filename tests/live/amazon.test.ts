import { existsSync } from "node:fs";
import { parseDocument } from "htmlparser2";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { AmazonCaptchaDetector } from "@/sites/amazon/shared/AmazonCaptchaDetector";
import { AmazonAodAdBuilder } from "@/sites/amazon/pdp/builders/AmazonAodAdBuilder";
import { AmazonAwdAdBuilder } from "@/sites/amazon/pdp/builders/AmazonAwdAdBuilder";
import { AmazonTwisterAdBuilder } from "@/sites/amazon/pdp/builders/AmazonTwisterAdBuilder";
import { AmazonPlpBuilder } from "@/sites/amazon/plp/AmazonPlpBuilder";
import { AmazonService } from "@/sites/amazon/shared/AmazonService";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import type { StopAt } from "@/shared/http/shared/types/http.types";
import type { AmazonAdBuildResult } from "@/sites/amazon/pdp/types/pdp.types";
import type { AmazonAdBuilderI } from "@/sites/amazon/pdp/interfaces/AmazonAdBuilderI";
import { buildAd, buildAmazonCountry } from "@@tests/support/factories";

// Real Amazon through the real webshare proxies (PROXY_LIST_TOKEN from .env).
// Catches layout changes that break the builders silently: it checks that
// pages are still recognized and prices still found, not exact values.
// Amazon blocks part of the requests (captcha, 503), those are retried and
// then skipped; a test fails only if nothing got through at all.

vi.mock("cron", async () => (await import("@@tests/support/cron")).cronModule);

if (existsSync(".env")) process.loadEnvFile();

// LIVE_ASINS / LIVE_MARKETS override the defaults, comma separated
const list = (value: string | undefined, fallback: string[]) =>
  value ? value.split(",").map((item) => item.trim()) : fallback;

// Batteries sold by Amazon itself in every EU marketplace under one ASIN:
// Amazon Basics AAA 36x, Amazon Basics AA 40x, Varta AA 40x
const asins = list(process.env.LIVE_ASINS, [
  "B00LH3DMUO",
  "B07MLFBJG3",
  "B001P026Z6",
]);
const markets = list(process.env.LIVE_MARKETS, [
  "de",
  "fr",
  "it",
  "es",
  "nl",
  "pl",
  "se",
]);
const ATTEMPTS = 5;

type Result = { code: string; asin: string } & (
  | AmazonAdBuildResult
  | { blocked: string }
);

let amazon: AmazonService;
const captchaDetector = new AmazonCaptchaDetector();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const fetchPage = (url: string, referer: string, stopAt?: StopAt) => {
  return amazon.get(url, referer, { stopAt }) as Promise<string>;
};

// Asks again through another random proxy when blocked, with a growing pause
// so the test itself does not trigger throttling
const scrape = async (
  url: string,
  referer: string,
  build: (html: string) => AmazonAdBuildResult & { isCaptcha?: boolean },
  { stopAt, retryInvalid = false }: { stopAt?: StopAt; retryInvalid?: boolean } = {}
) => {
  let blocked = "";

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const result = build(await fetchPage(url, referer, stopAt));
      if (!result.isCaptcha && !(retryInvalid && result.isValid === false)) return result;
      blocked = result.isCaptcha ? "captcha" : "invalid";
    } catch (e: any) {
      blocked = e.status ? `HTTP ${e.status}` : e.message;
    }
    await sleep(1000 * attempt);
  }

  return { blocked };
};

const scrapeAll = (builder: AmazonAdBuilderI, codes: string[], retryInvalid = false) =>
  Promise.all(
    asins.flatMap((asin) =>
      codes.map(async (code): Promise<Result> => {
        const ad = buildAd({ asin });
        const { url, referer } = builder.buildUrl(buildAmazonCountry({ tld: code }), ad);
        const result = await scrape(
          url,
          referer,
          (html) => {
            const trimmed = builder.trimHtml(html);
            return captchaDetector.detect(trimmed) ? { isCaptcha: true } : builder.build(parseDocument(trimmed));
          },
          { stopAt: builder.stopAt, retryInvalid }
        );
        return { code, asin, ...result };
      })
    )
  );

const summarize = (results: Result[]) =>
  results.map((result) =>
    "blocked" in result
      ? `${result.asin} ${result.code}: blocked (${result.blocked})`
      : `${result.asin} ${result.code}: ${result.price ?? "no price"} / ${result.shippedByAmazon ?? "-"}`
  );

const answeredOf = (results: Result[]) =>
  results.filter(
    (result): result is Result & AmazonAdBuildResult => !("blocked" in result)
  );

describe("live Amazon", () => {
  beforeAll(async () => {
    if (!process.env.PROXY_API_KEY) {
      throw new Error("PROXY_API_KEY is missing, set it in .env");
    }

    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await ProxyService.getInstance().load();
    amazon = AmazonService.getInstance();
    TokenBucketQueue.getInstance().concurrency = 4;
  });

  it("finds the buy box offer in the offers fragment", async () => {
    const results = await scrapeAll(new AmazonAodAdBuilder(), markets);
    console.info(summarize(results).join("\n"));

    const answered = answeredOf(results);
    const invalid = answered.filter((result) => !result.isValid);
    const priced = answered.filter((result) => result.price! > 0);

    expect(answered.length, "every request was blocked").toBeGreaterThan(0);
    // A response that is not a block must be the fragment we asked for
    expect(summarize(invalid), "not an offers fragment").toEqual([]);
    // Products Amazon sells everywhere have an offer in most markets
    expect(priced.length).toBeGreaterThanOrEqual(answered.length * 0.75);
    // The test products are sold by Amazon, so a broken shipper selector shows here
    expect(priced.some((result) => result.shippedByAmazon === true), "no Amazon shipper").toBe(true);
  });

  it("finds the buy box offer through twister", async () => {
    const twisterMarkets = markets.filter((code) => ["de", "fr"].includes(code));
    const results = await scrapeAll(new AmazonTwisterAdBuilder(), twisterMarkets, true);
    console.info(summarize(results).join("\n"));

    const answered = answeredOf(results);
    const priced = answered.filter((result) => result.price! > 0);

    expect(answered.length, "every request was blocked").toBeGreaterThan(0);
    expect(priced.length).toBeGreaterThanOrEqual(answered.length * 0.75);
    // The test products are sold by Amazon, so a broken shipper selector shows here
    expect(priced.some((result) => result.shippedByAmazon === true), "no Amazon shipper").toBe(true);
  });

  it("finds the buy box offer through gp/aw/d", async () => {
    const awdMarkets = markets.filter((code) => ["de", "fr"].includes(code));
    const results = await scrapeAll(new AmazonAwdAdBuilder(), awdMarkets, true);
    console.info(summarize(results).join("\n"));

    const answered = answeredOf(results);
    const priced = answered.filter((result) => result.price! > 0);

    expect(answered.length, "every request was blocked").toBeGreaterThan(0);
    expect(priced.length).toBeGreaterThanOrEqual(answered.length * 0.75);
    // The test products are sold by Amazon, so a broken shipper selector shows here
    expect(priced.some((result) => result.shippedByAmazon === true), "no Amazon shipper").toBe(true);
  });

  it("finds products and the last page on an amazon.pl listing", async () => {
    const builder = new AmazonPlpBuilder();
    let built: ReturnType<AmazonPlpBuilder["build"]> | undefined;

    // A listing without products counts as blocked, so it is asked again
    await scrape("pl/s?i=electronics&s=date-desc-rank", "pl/b?node=1", (html) => {
      built = builder.build(parseDocument(html), "electronics");
      return { isCaptcha: !built.isValid || !built.ads.length };
    });
    console.info("pl listing:", built?.ads.length, "ads,", built?.lastPage, "pages");

    expect(built?.ads.length).toBeGreaterThan(0);
    expect(built?.ads[0]).toMatchObject({
      asin: expect.stringMatching(/^[A-Z0-9]{10}$/),
      name: expect.any(String),
      image: expect.stringMatching(/^https:\/\//),
    });
    expect(built?.lastPage).toBeGreaterThan(1);
  });
});
