import { describe, expect, it, vi } from "vitest";
import { AmazonDetailsRunner } from "@/sites/amazon/details/AmazonDetailsRunner";
import type { ProxySession } from "@/shared/on-demand/ProxySession";
import type { PageResponse } from "@/shared/on-demand/on-demand.types";
import type { MetricsService } from "@/shared/metrics/MetricsService";
import { captchaPage, interstitialPage } from "@@tests/support/html";

const product = '<span id="productTitle">Transcend</span><div id="feature-bullets"><li>MLC</li></div>';
const captchaWithKeywords = `<form method="get" action="/errors/validateCaptcha"><input type="hidden" name="amzn" value="x" /><input name="field-keywords" value="ABC" /></form>`;
const input = { asin: "B07CZC6XHS", tld: "pl" };
const productUrl = "https://www.amazon.pl/dp/B07CZC6XHS";

const page = (html: string, status = 200): PageResponse => ({ status, html });

const setup = (...gets: PageResponse[]) => {
  const session = { get: vi.fn(async () => gets.shift() ?? page(product)) };
  const metrics = { increment: vi.fn() };
  const runner = new AmazonDetailsRunner(undefined, undefined, metrics as unknown as MetricsService);
  return { session, metrics, run: () => runner.run(input, session as unknown as ProxySession) };
};

describe("AmazonDetailsRunner", () => {
  it("returns the details of the product page", async () => {
    const { session, metrics, run } = setup(page(product));

    expect(await run()).toEqual({ details: "Tytuł: Transcend\nCechy: MLC" });
    expect(session.get).toHaveBeenCalledWith(productUrl, { referer: "https://www.amazon.pl/" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "data" });
  });

  it("returns empty details for a 404", async () => {
    const { metrics, run } = setup(page("", 404));

    expect(await run()).toEqual({ details: "" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "no_data" });
  });

  it("throws http_<status> for another error status", async () => {
    const { run } = setup(page("", 503));

    await expect(run()).rejects.toMatchObject({ status: 503 });
  });

  it("solves the validateCaptcha form and fetches again", async () => {
    const { session, metrics, run } = setup(page(captchaWithKeywords), page(""), page(product));

    expect(await run()).toEqual({ details: "Tytuł: Transcend\nCechy: MLC" });
    expect(session.get).toHaveBeenNthCalledWith(
      2,
      "https://www.amazon.pl/errors/validateCaptcha?amzn=x&field-keywords=ABC",
      { referer: productUrl }
    );
    expect(session.get).toHaveBeenNthCalledWith(3, productUrl, { referer: "https://www.amazon.pl/" });
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "ok" });
  });

  it("throws captcha when the captcha comes back after unlocking", async () => {
    const { session, metrics, run } = setup(page(captchaPage), page(""), page(captchaPage));

    await expect(run()).rejects.toMatchObject({ code: "captcha" });
    expect(session.get).toHaveBeenCalledTimes(3);
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("throws captcha when the unlock answer is an error", async () => {
    const { session, metrics, run } = setup(page(captchaPage), page("", 403));

    await expect(run()).rejects.toMatchObject({ code: "captcha" });
    expect(session.get).toHaveBeenCalledTimes(2);
    expect(metrics.increment).toHaveBeenCalledWith("unlocks", { outcome: "failed" });
  });

  it("throws captcha for the bm-verify interstitial without unlocking", async () => {
    const { session, metrics, run } = setup(page(interstitialPage));

    await expect(run()).rejects.toMatchObject({ code: "captcha" });
    expect(session.get).toHaveBeenCalledTimes(1);
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "captcha" });
    expect(metrics.increment).not.toHaveBeenCalledWith("unlocks", expect.anything());
  });

  it("throws blocked for a 200 page that is not a product page", async () => {
    const { metrics, run } = setup(page("<div>Przepraszamy</div>"));

    await expect(run()).rejects.toMatchObject({ code: "blocked" });
    expect(metrics.increment).toHaveBeenCalledWith("responses", { outcome: "blocked" });
  });
});
