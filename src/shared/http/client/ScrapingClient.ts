import { text } from "node:stream/consumers";
import { setImmediate } from "node:timers/promises";
import { HttpStatusError } from "@/shared/http/shared/HttpStatusError";
import type { Http2Endpoint } from "@/shared/http/proxy/Http2Endpoint";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { StopAtReader } from "@/shared/http/client/StopAtReader";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { toRedirectUrl } from "@/shared/http/shared/helpers/to-redirect-url";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { toNetworkError } from "@/shared/http/client/helpers/to-network-error";
import { toRequestOutcome } from "@/shared/metrics/helpers/to-request-outcome";
import type { DirectBlockOutcome, Route, ScrapingRequest, ShopResponse, StopAt } from "@/shared/http/shared/types/http.types";
import type { MetricLabels, RequestOutcome } from "@/shared/metrics/types/metrics.types";

const BLOCK_STATUSES: Record<number, DirectBlockOutcome> = {
  403: "blocked",
  429: "blocked",
  503: "throttled",
};

const TIMEOUT_MS = 20 * 1000;

export class ScrapingClient {
  private static instance: ScrapingClient;
  private proxyService: ProxyService;
  private queueService: TokenBucketQueue;
  private metricsService: MetricsService;
  private stopAtReader: StopAtReader;

  private constructor(
    proxyService = ProxyService.getInstance(),
    queueService = TokenBucketQueue.getInstance(),
    metricsService = MetricsService.getInstance(),
    stopAtReader = new StopAtReader()
  ) {
    this.proxyService = proxyService;
    this.queueService = queueService;
    this.metricsService = metricsService;
    this.stopAtReader = stopAtReader;
  }

  public static getInstance(): ScrapingClient {
    if (!ScrapingClient.instance) {
      ScrapingClient.instance = new ScrapingClient();
    }

    return ScrapingClient.instance;
  }

  // Resolves to undefined when the request was cancelled while queued
  get(url: string, request: ScrapingRequest = {}) {
    return new Promise<string | undefined>((resolve, reject) => {
      this.queueService.request(async () => {
        await this.execute(url, request).then(resolve, reject);
        await setImmediate();
      }, request.isCancelled);
    });
  }

  private async execute(
    url: string,
    { referer, labels = {}, proxyType, stopAt, isCancelled, isThrottled }: ScrapingRequest
  ): Promise<string | undefined> {
    if (isCancelled?.()) return;

    const host = new URL(url).hostname;
    const endpoint = this.proxyService.getEndpoint(host, proxyType);
    if (labels.country) this.proxyService.setCountry(host, labels.country);
    const { route } = endpoint;
    const startedAt = Date.now();

    try {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const data = await this.fetch(endpoint, url, { referer, stopAt }, signal);
      this.report(endpoint, host, isThrottled?.(data) ? "throttled" : undefined, labels);
      this.record("ok", route, labels, startedAt);
      return data;
    } catch (e: any) {
      if (e?.status) this.report(endpoint, host, BLOCK_STATUSES[e.status], labels);
      const outcome = toRequestOutcome(e);
      this.record(outcome, route, labels, startedAt);
      if (outcome === "network") {
        this.metricsService.increment(`network_errors_${route}`, { ...labels, outcome: toNetworkError(e) });
      }
      throw e;
    }
  }

  private report(
    endpoint: Http2Endpoint,
    host: string,
    outcome: DirectBlockOutcome | undefined,
    { country }: MetricLabels
  ) {
    const block = this.proxyService.report(endpoint, host, outcome);
    if (block) this.metricsService.increment(`blocks_${endpoint.route}`, { country, outcome: block });
  }

  private async fetch(
    endpoint: Http2Endpoint,
    url: string,
    { referer, stopAt }: ScrapingRequest,
    signal: AbortSignal
  ) {
    const headers: [string, string][] = referer ? [["referer", referer]] : [];

    for (let hops = 0, target = new URL(url); ; hops++) {
      const response = await endpoint.request(target.hostname, target.pathname + target.search, headers, signal);
      if (response.status < 300 || response.status >= 400) return this.read(response, stopAt);

      response.body.destroy();
      target = toRedirectUrl(response, target, hops);
    }
  }

  private async read({ status, body }: ShopResponse, stopAt?: StopAt) {
    try {
      if (status >= 400) throw new HttpStatusError(status);

      return stopAt ? await this.stopAtReader.read(body, stopAt) : await text(body);
    } catch (e) {
      body.destroy();
      throw e;
    }
  }

  private record(
    outcome: RequestOutcome,
    route: Route,
    labels: MetricLabels,
    startedAt: number
  ) {
    this.metricsService.increment("requests", { ...labels, outcome });
    this.metricsService.increment(`requests_${route}`, { ...labels, outcome });
    this.metricsService.increment("request_ms", labels, Date.now() - startedAt);
  }
}
