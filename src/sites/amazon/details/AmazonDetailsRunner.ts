import type { Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { HttpStatusError } from "@/shared/http/HttpStatusError";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { OnDemandResponseOutcome, UnlockOutcome } from "@/shared/metrics/metrics.types";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { ProxySession } from "@/shared/on-demand/ProxySession";
import { find, findAll } from "@/shared/utils/html";
import { AmazonCaptchaDetector } from "@/sites/amazon/AmazonCaptchaDetector";
import { AmazonDetailsParser } from "@/sites/amazon/details/AmazonDetailsParser";
import type { AmazonDetailsInput, AmazonDetailsOutput } from "@/sites/amazon/details/details.types";

// The regular product page; a captcha form is answered once in the same session
export class AmazonDetailsRunner {
  constructor(
    private parser = new AmazonDetailsParser(),
    private captchaDetector = new AmazonCaptchaDetector(),
    private metricsService = MetricsService.getInstance()
  ) {}

  async run({ asin, tld }: AmazonDetailsInput, session: ProxySession): Promise<AmazonDetailsOutput> {
    const origin = `https://www.amazon.${tld}/`;
    const url = `${origin}dp/${asin}`;
    const getPage = () => session.get(url, { referer: origin });

    let page = await getPage();
    if (page.status === 404) return this.read("");
    if (page.status >= 400) throw new HttpStatusError(page.status);

    if (this.captchaDetector.detect(page.html)) {
      const form = find('form[action*="validateCaptcha"]', parseDocument(page.html));
      if (!form) return this.fail("captcha");

      const unlocked = await this.unlock(form, url, session);
      page = unlocked ? await getPage() : page;
      if (!unlocked || page.status >= 400 || this.captchaDetector.detect(page.html)) {
        this.count("unlocks", "failed");
        return this.fail("captcha");
      }
      this.count("unlocks", "ok");
    }

    if (!this.parser.isProductPage(page.html)) return this.fail("blocked");
    return this.read(this.parser.getDetails(page.html));
  }

  // GETs the form's action with its inputs, as the browser submits it
  private async unlock(form: Element, url: string, session: ProxySession) {
    const action = new URL(form.attribs.action, url);
    for (const input of findAll("input[name]", form)) {
      action.searchParams.set(input.attribs.name, input.attribs.value ?? "");
    }
    const { status } = await session.get(action.href, { referer: url });
    return status < 400;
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
