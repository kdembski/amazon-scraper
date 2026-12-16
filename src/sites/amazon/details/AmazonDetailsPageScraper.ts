import type { Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { HttpStatusError } from "@/shared/http/HttpStatusError";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome, UnlockOutcome } from "@/shared/metrics/metrics.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import { find, findAll } from "@/shared/utils/html";
import { AmazonCaptchaDetector } from "@/sites/amazon/AmazonCaptchaDetector";
import { AmazonDetailsParser } from "@/sites/amazon/details/AmazonDetailsParser";
import type { AmazonDetailsInput, AmazonDetailsOutput } from "@/sites/amazon/details/details.types";

export const MAX_PAGE_FETCHES = 6;

const TWISTER_PARAMS = "mType=full&json=1&isUDPFlag=1&dpxAjaxFlag=1&isFlushing=2&psc=1";

// Twister first (only products with variants have it, the others answer 404), then the product page until its
// details carry facts, each further fetch in a new client: a session that got the page without facts keeps
// getting it. A captcha form is answered once per page fetch. Direct: proxy IPs get the page without its details.
export class AmazonDetailsPageScraper implements OnDemandRunner {
  readonly direct = true;

  constructor(
    private parser = new AmazonDetailsParser(),
    private captchaDetector = new AmazonCaptchaDetector(),
    private metricsService = MetricsService.getInstance(),
    private createClient = () => new OnDemandClient(OnDemandProxyPool.getInstance().getUrl(true))
  ) {}

  async execute({ asin, tld }: AmazonDetailsInput, client: OnDemandClient): Promise<AmazonDetailsOutput> {
    const origin = `https://www.amazon.${tld}/`;
    const url = `${origin}gp/aw/d/${asin}`;

    const twister = await this.getTwisterDetails(asin, url, origin, client);
    if (twister) return this.read(twister);

    let details = "";
    for (let fetch = 1; fetch <= MAX_PAGE_FETCHES; fetch++) {
      let page: string;
      try {
        page = await this.getPageDetails(url, origin, fetch === 1 ? client : this.createClient());
      } catch (e) {
        if (!details) throw e;
        continue;
      }
      if (!page) return this.read("");

      details = page.length > details.length ? page : details;
      if (this.parser.hasFacts(page)) break;
    }

    return this.read(details);
  }

  private async getTwisterDetails(asin: string, url: string, origin: string, client: OnDemandClient) {
    const query = `asinList=${asin}&id=${asin}&parentAsin=${asin}&${TWISTER_PARAMS}`;
    const { status, html } = await client.get(`${origin}gp/twister/ajaxv2?${query}`, { referer: url });
    if (status === 404) return "";
    if (status >= 400) throw new HttpStatusError(status);

    return this.parser.getTwisterDetails(html);
  }

  // "" for a 404
  private async getPageDetails(url: string, origin: string, client: OnDemandClient) {
    const getPage = () => client.get(url, { referer: origin });

    let page = await getPage();
    if (page.status === 404) return "";
    if (page.status >= 400) throw new HttpStatusError(page.status);

    if (this.captchaDetector.detect(page.html)) {
      const form = find('form[action*="validateCaptcha"]', parseDocument(page.html));
      if (!form) return this.fail("captcha");

      // The unlock redirects to the product page, which then needs no fetch of its own
      const unlocked = await this.unlock(form, url, client);
      if (unlocked) page = this.parser.isProductPage(unlocked.html) ? unlocked : await getPage();
      if (!unlocked || page.status >= 400 || this.captchaDetector.detect(page.html)) {
        this.count("unlocks", "failed");
        return this.fail("captcha");
      }
      this.count("unlocks", "ok");
    }

    if (!this.parser.isProductPage(page.html)) return this.fail("blocked");
    return this.parser.getDetails(page.html);
  }

  // GETs the form's action with its inputs, as the browser submits it
  private async unlock(form: Element, url: string, client: OnDemandClient) {
    const action = new URL(form.attribs.action, url);
    for (const input of findAll("input[name]", form)) {
      action.searchParams.set(input.attribs.name, input.attribs.value ?? "");
    }
    const answer = await client.get(action.href, { referer: url });
    return answer.status < 400 ? answer : undefined;
  }

  private read(details: string) {
    this.count("responses", details ? "data" : "no_data");
    return { details };
  }

  private fail(outcome: "blocked" | "captcha"): never {
    this.count("responses", outcome);
    throw new OnDemandError(outcome);
  }

  private count(metric: "responses", outcome: OnDemandResponseOutcome): void;
  private count(metric: "unlocks", outcome: UnlockOutcome): void;
  private count(metric: string, outcome: string) {
    this.metricsService.increment(metric, { outcome });
  }
}
