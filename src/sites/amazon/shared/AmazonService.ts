import { AmazonCaptchaDetector } from "@/sites/amazon/shared/AmazonCaptchaDetector";
import type { ScrapingRequest } from "@/shared/http/shared/types/http.types";
import { ScrapingClient } from "@/shared/http/client/ScrapingClient";

const BASE_URL = "https://www.amazon.";

export class AmazonService {
  private static instance: AmazonService;
  private scrapingClient: ScrapingClient;
  private captchaDetector: AmazonCaptchaDetector;

  private constructor(
    scrapingClient = ScrapingClient.getInstance(),
    captchaDetector = new AmazonCaptchaDetector()
  ) {
    this.scrapingClient = scrapingClient;
    this.captchaDetector = captchaDetector;
  }

  public static getInstance(): AmazonService {
    if (!AmazonService.instance) {
      AmazonService.instance = new AmazonService();
    }

    return AmazonService.instance;
  }

  get(url: string, referer: string, request: Omit<ScrapingRequest, "referer" | "labels"> = {}) {
    return this.scrapingClient.get(`${BASE_URL}${url}`, {
      ...request,
      referer: `${BASE_URL}${referer}`,
      labels: { country: url.split("/")[0] },
      isThrottled: (html) => this.captchaDetector.detect(html),
    });
  }
}
