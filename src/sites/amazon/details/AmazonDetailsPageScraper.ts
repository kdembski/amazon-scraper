import type { Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import _ from "lodash";
import { HttpStatusError } from "@/shared/http/shared/HttpStatusError";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { OnDemandPageReporter } from "@/shared/on-demand/OnDemandPageReporter";
import { find, findAll } from "@/sites/shared/helpers/html";
import { AmazonCaptchaDetector } from "@/sites/amazon/shared/AmazonCaptchaDetector";
import { AmazonDetailsBuilder } from "@/sites/amazon/details/AmazonDetailsBuilder";
import { AmazonDetailsParser } from "@/sites/amazon/details/AmazonDetailsParser";
import type { AmazonDetailsInputDto, AmazonDetailsOutputDto } from "@/sites/amazon/details/dtos/AmazonDetailsDtos";
import type { AmazonDetailsPage } from "@/sites/amazon/details/types/details.types";
import { toTwisterPath } from "@/sites/amazon/shared/helpers/to-twister-path";

export const MAX_PAGE_FETCHES = 6;

// Leaves the rest of the backend's 30 s to the other attempts and to sending the page already fetched
const PAGE_FETCHES_TIMEOUT_MS = 10 * 1000;

const EMPTY_PAGE: AmazonDetailsPage = { facts: [], texts: [], byline: "", used: false, detailed: false };

// Twister first (only products with variants have it, the others answer 404), then the product page until it
// carries the full details, each further fetch in a new client: a session that got the page without facts keeps
// getting it. A captcha form is answered once per page fetch. Direct: proxy IPs get the page without its details.
export class AmazonDetailsPageScraper implements OnDemandRunnerI {
  readonly direct = true;
  private parser: AmazonDetailsParser;
  private builder: AmazonDetailsBuilder;
  private captchaDetector: AmazonCaptchaDetector;
  private createClient: (signal?: AbortSignal) => OnDemandClient;
  private reporter: OnDemandPageReporter;
  // Inputs past twister: a retry of the request passes the same object
  private pastTwister = new WeakSet<AmazonDetailsInputDto>();

  constructor(
    parser = new AmazonDetailsParser(),
    builder = new AmazonDetailsBuilder(),
    captchaDetector = new AmazonCaptchaDetector(),
    reporter = new OnDemandPageReporter(),
    createClient = (signal?: AbortSignal) => new OnDemandClient(ProxyService.getInstance().getProxyUrl(true), signal)
  ) {
    this.parser = parser;
    this.builder = builder;
    this.captchaDetector = captchaDetector;
    this.createClient = createClient;
    this.reporter = reporter;
  }

  async execute(input: AmazonDetailsInputDto, client: OnDemandClient): Promise<AmazonDetailsOutputDto> {
    const { asin, tld } = input;
    const origin = `https://www.amazon.${tld}/`;
    const url = `${origin}gp/aw/d/${asin}`;

    if (!this.pastTwister.has(input)) {
      const twister = await this.getTwisterPage(asin, url, origin, client);
      if (twister && this.parser.hasFacts(twister)) return this.read(twister);

      this.pastTwister.add(input);
    }

    return this.read((await this.getFullestPage(url, origin, client)) ?? EMPTY_PAGE);
  }

  // The first product page with the full details, else the fullest one; undefined when the first fetch is a 404
  private async getFullestPage(url: string, origin: string, client: OnDemandClient) {
    const signal = AbortSignal.any(_.compact([client.signal, AbortSignal.timeout(PAGE_FETCHES_TIMEOUT_MS)]));
    let fullest: AmazonDetailsPage | undefined;

    for (let fetch = 1; fetch <= MAX_PAGE_FETCHES; fetch++) {
      if (fullest && signal.aborted) return fullest;

      try {
        const page = await this.getProductPage(url, origin, fetch === 1 ? client : this.createClient(signal));
        if (!page) return fullest;
        if (page.detailed) return page;

        fullest = this.isFuller(page, fullest) ? page : fullest;
      } catch (e) {
        if (!fullest) throw e;
      }
    }

    return fullest;
  }

  // undefined for a 404
  private async getTwisterPage(asin: string, url: string, origin: string, client: OnDemandClient) {
    const html = await this.getHtml(`${origin}${toTwisterPath(asin)}`, url, client);
    if (html === undefined) return;

    return this.parser.getTwisterPage(html);
  }

  // undefined for a 404
  private async getProductPage(url: string, origin: string, client: OnDemandClient) {
    const received = await this.getHtml(url, origin, client);
    if (received === undefined) return;

    const isCaptcha = this.captchaDetector.detect(received);
    const html = isCaptcha ? await this.passCaptcha(received, url, origin, client) : received;
    if (!this.parser.isProductPage(html)) return this.reporter.fail("blocked");

    return this.parser.getPage(html);
  }

  // undefined for a 404
  private async getHtml(url: string, referer: string, client: OnDemandClient) {
    const { status, html } = await client.get(url, { referer });
    if (status === 404) return;
    if (status >= 400) throw new HttpStatusError(status);

    return html;
  }

  // The page behind the captcha
  private async passCaptcha(html: string, url: string, origin: string, client: OnDemandClient) {
    const form = find('form[action*="validateCaptcha"]', parseDocument(html));
    if (!form) return this.reporter.fail("captcha");

    // The unlock redirects to the product page, which then needs no fetch of its own
    const unlocked = await this.unlock(form, url, client);
    const needsFetch = unlocked && !this.parser.isProductPage(unlocked.html);
    const page = needsFetch ? await client.get(url, { referer: origin }) : unlocked;
    if (!page || page.status >= 400 || this.captchaDetector.detect(page.html)) {
      this.reporter.countUnlock("failed");
      return this.reporter.fail("captcha");
    }

    this.reporter.countUnlock("ok");
    return page.html;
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

  // More facts, with the same number longer texts
  private isFuller(page: AmazonDetailsPage, other?: AmazonDetailsPage) {
    if (!other) return true;
    if (page.facts.length !== other.facts.length) return page.facts.length > other.facts.length;

    return this.getTextLength(page) > this.getTextLength(other);
  }

  private getTextLength({ byline, texts }: AmazonDetailsPage) {
    return byline.length + texts.join("").length;
  }

  private read(page: AmazonDetailsPage) {
    const output = this.builder.build(page);
    this.reporter.countResponse(page.facts.length || page.texts.length || page.byline ? "data" : "no_data");
    return output;
  }
}
