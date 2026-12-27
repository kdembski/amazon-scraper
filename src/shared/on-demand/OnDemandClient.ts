import { text } from "node:stream/consumers";
import type { Fingerprint, ShopResponse } from "@/shared/http/shared/types/http.types";
import { FingerprintGenerator } from "@/shared/http/shared/FingerprintGenerator";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { toRedirectUrl } from "@/shared/http/shared/helpers/to-redirect-url";
import { OnDemandHttp2Endpoint } from "@/shared/on-demand/OnDemandHttp2Endpoint";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { toRequestOutcome } from "@/shared/metrics/helpers/to-request-outcome";
import type { PageResponse } from "@/shared/on-demand/types/on-demand.types";

const TIMEOUT_MS = 20 * 1000;
const LANGUAGE = "pl-PL,pl;q=0.9";

type GetOptions = { referer?: string; headers?: Record<string, string> };
type SendOptions = { method: string; headers: Record<string, string>; body?: string };

// One proxy IP (or direct without one), one fingerprint and one cookie jar, for one attempt of an on-demand request
export class OnDemandClient {
  private cookies = new Map<string, Map<string, string>>();
  private fingerprint: Fingerprint;
  private endpoint: OnDemandHttp2Endpoint;
  private metricsService: MetricsService;
  private queueService: TokenBucketQueue;

  constructor(
    proxyUrl?: string,
    fingerprint: Fingerprint = new FingerprintGenerator().next(),
    endpoint = new OnDemandHttp2Endpoint(proxyUrl, fingerprint),
    metricsService = MetricsService.getInstance(),
    queueService = TokenBucketQueue.getInstance()
  ) {
    this.fingerprint = fingerprint;
    this.endpoint = endpoint;
    this.metricsService = metricsService;
    this.queueService = queueService;
  }

  get(url: string, options: GetOptions = {}) {
    return this.queued(() => this.fetchPage(url, options));
  }

  post(url: string, form: Record<string, string>, headers: Record<string, string>) {
    return this.queued(() => this.postForm(url, form, headers));
  }

  private queued<T>(callback: () => Promise<T>) {
    return new Promise<T>((resolve, reject) => {
      this.queueService.request(() => callback().then(resolve, reject));
    });
  }

  private async fetchPage(url: string, { referer, headers = {} }: GetOptions): Promise<PageResponse> {
    const extra = referer ? { ...headers, referer } : headers;

    for (let hops = 0, target = new URL(url); ; hops++) {
      const response = await this.send(target, { method: "GET", headers: extra });
      if (response.status < 300 || response.status >= 400) return this.read(response);

      response.body.destroy();
      target = toRedirectUrl(response, target, hops);
    }
  }

  private async postForm(url: string, form: Record<string, string>, headers: Record<string, string>) {
    const response = await this.send(new URL(url), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", ...headers },
      body: new URLSearchParams(form).toString(),
    });
    return this.read(response);
  }

  private async send(url: URL, { method, headers, body }: SendOptions) {
    const cookie = this.getCookie(url.hostname);
    const startedAt = Date.now();

    try {
      const response = await this.endpoint.request(url.hostname, url.pathname + url.search, {
        method,
        headers: {
          ...Object.fromEntries(this.fingerprint.headers),
          "accept-language": LANGUAGE,
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      this.storeCookies(url.hostname, response.headers["set-cookie"] ?? []);
      this.record(response.status >= 400 ? `http_${response.status}` : "ok", startedAt);
      return response;
    } catch (e) {
      this.record(toRequestOutcome(e), startedAt);
      throw e;
    }
  }

  private async read(response: ShopResponse): Promise<PageResponse> {
    return { status: response.status, html: await text(response.body) };
  }

  private getCookie(host: string) {
    const jar = this.cookies.get(host);
    if (!jar?.size) return;

    return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  private storeCookies(host: string, setCookies: string[]) {
    if (!setCookies.length) return;

    const jar = this.cookies.get(host) ?? new Map<string, string>();
    for (const setCookie of setCookies) {
      const [pair] = setCookie.split(";");
      const index = pair.indexOf("=");
      if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
    }
    this.cookies.set(host, jar);
  }

  private record(outcome: string, startedAt: number) {
    this.metricsService.increment("requests", { outcome });
    this.metricsService.increment("request_ms", {}, Date.now() - startedAt);
  }
}
