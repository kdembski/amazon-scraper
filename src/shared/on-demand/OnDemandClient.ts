import { text } from "node:stream/consumers";
import _ from "lodash";
import type { ShopResponse } from "@/shared/http/shared/types/http.types";
import { FingerprintGenerator } from "@/shared/http/shared/FingerprintGenerator";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { timedOut } from "@/shared/http/shared/helpers/abort";
import { toRedirectUrl } from "@/shared/http/shared/helpers/to-redirect-url";
import { Http2Endpoint } from "@/shared/http/proxy/Http2Endpoint";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { ShopConnector } from "@/shared/http/proxy/ShopConnector";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { toRequestOutcome } from "@/shared/metrics/helpers/to-request-outcome";
import type { PageResponse } from "@/shared/on-demand/types/on-demand.types";

const TIMEOUT_MS = 20 * 1000;
const LANGUAGE = "pl-PL,pl;q=0.9";

type GetOptions = { referer?: string; signal?: AbortSignal };
type SendOptions = { headers: Record<string, string>; body?: string; signal?: AbortSignal };

// One proxy IP (or direct without one), one fingerprint and one cookie jar, for one attempt of an on-demand request;
// the signal ends all its requests, also the queued ones
export class OnDemandClient {
  readonly signal?: AbortSignal;
  private cookies = new Map<string, Map<string, string>>();
  private endpoint: Http2Endpoint;
  private metricsService: MetricsService;
  private queueService: TokenBucketQueue;

  constructor(
    proxyUrl?: string,
    signal?: AbortSignal,
    endpoint = OnDemandClient.createEndpoint(proxyUrl),
    metricsService = MetricsService.getInstance(),
    queueService = TokenBucketQueue.getInstance()
  ) {
    this.signal = signal;
    this.endpoint = endpoint;
    this.metricsService = metricsService;
    this.queueService = queueService;
  }

  // One session per host, all with the same fingerprint
  private static createEndpoint(proxyUrl?: string) {
    const fingerprint = new FingerprintGenerator().next();
    const route = proxyUrl ? "proxy" : "direct4";
    const connector = new ShopConnector((socket, host, route) => ProxyService.getInstance().track(socket, host, route));

    return new Http2Endpoint(
      route,
      (host, _fingerprint, signal) => connector.connect(host, route, fingerprint, signal, proxyUrl),
      Infinity,
      undefined,
      { next: () => fingerprint }
    );
  }

  get(url: string, options: GetOptions = {}) {
    const signal = this.withOwn(options.signal);
    return this.queued(() => this.fetchPage(url, { ...options, signal }), signal);
  }

  post(url: string, form: Record<string, string>, headers: Record<string, string>) {
    return this.queued(() => this.postForm(url, form, headers), this.signal);
  }

  private withOwn(signal?: AbortSignal) {
    return AbortSignal.any(_.compact([this.signal, signal]));
  }

  // Rejects without a request when the signal aborted while queued
  private queued<T>(callback: () => Promise<T>, signal?: AbortSignal) {
    const isCancelled = () => !!signal?.aborted;

    return new Promise<T>((resolve, reject) => {
      this.queueService.request(async () => {
        if (isCancelled()) return reject(timedOut());

        await callback().then(resolve, reject);
      }, isCancelled);
    });
  }

  private async fetchPage(url: string, { referer, signal }: GetOptions): Promise<PageResponse> {
    const headers: Record<string, string> = referer ? { referer } : {};

    for (let hops = 0, target = new URL(url); ; hops++) {
      const response = await this.send(target, { headers, signal });
      if (response.status < 300 || response.status >= 400) return this.read(response);

      response.body.destroy();
      target = toRedirectUrl(response, target, hops);
    }
  }

  private async postForm(url: string, form: Record<string, string>, headers: Record<string, string>) {
    const response = await this.send(new URL(url), {
      headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", ...headers },
      body: new URLSearchParams(form).toString(),
      signal: this.signal,
    });
    return this.read(response);
  }

  private async send(url: URL, { headers, body, signal }: SendOptions) {
    const cookie = this.getCookie(url.hostname);
    const startedAt = Date.now();

    try {
      const response = await this.endpoint.request(
        url.hostname,
        url.pathname + url.search,
        Object.entries({ "accept-language": LANGUAGE, ...(cookie ? { cookie } : {}), ...headers }),
        AbortSignal.any(_.compact([AbortSignal.timeout(TIMEOUT_MS), signal])),
        body
      );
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
