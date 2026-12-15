import { HttpStatusError } from "@/shared/http/HttpStatusError";
import type { Fingerprint } from "@/shared/http/http.types";
import { FingerprintGenerator } from "@/shared/http/FingerprintGenerator";
import { timedOut } from "@/shared/http/abort";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { toRequestOutcome } from "@/shared/metrics/toRequestOutcome";
import { proxyFetch } from "@/shared/on-demand/proxyFetch";
import type { PageResponse } from "@/shared/on-demand/on-demand.types";

const TIMEOUT_MS = 20 * 1000;
const MAX_HOPS = 5;
const LANGUAGE = "pl-PL,pl;q=0.9";

type GetOptions = { referer?: string; headers?: Record<string, string> };

// One proxy IP, one fingerprint and one cookie jar, for one attempt of an on-demand request
export class ProxySession {
  private cookies = new Map<string, Map<string, string>>();

  constructor(
    proxyUrl: string,
    private fingerprint: Fingerprint = new FingerprintGenerator().next(),
    private fetchFn = proxyFetch(proxyUrl, fingerprint),
    private metricsService = MetricsService.getInstance()
  ) {}

  async get(url: string, { referer, headers = {} }: GetOptions = {}): Promise<PageResponse> {
    const extra = referer ? { ...headers, referer } : headers;

    for (let hops = 0, target = new URL(url); ; hops++) {
      const response = await this.send(target, { method: "GET", headers: extra });
      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400) return this.read(response);

      await response.body?.cancel();
      const next = location ? new URL(location, target) : undefined;
      if (!next || next.hostname !== target.hostname || hops >= MAX_HOPS) {
        throw new HttpStatusError(response.status);
      }
      target = next;
    }
  }

  async post(url: string, form: Record<string, string>, headers: Record<string, string>) {
    const response = await this.send(new URL(url), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", ...headers },
      body: new URLSearchParams(form).toString(),
    });
    return this.read(response);
  }

  private async send(url: URL, init: { method: string; headers: Record<string, string>; body?: string }) {
    const cookie = this.getCookie(url.hostname);
    const headers = {
      ...Object.fromEntries(this.fingerprint.headers),
      "accept-language": LANGUAGE,
      ...(cookie ? { cookie } : {}),
      ...init.headers,
    };
    const startedAt = Date.now();

    try {
      const response = await this.fetchFn(url.href, {
        ...init,
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      this.storeCookies(url.hostname, response.headers.getSetCookie());
      this.record(response.status >= 400 ? `http_${response.status}` : "ok", startedAt);
      return response;
    } catch (e: any) {
      const error = e?.name === "TimeoutError" ? timedOut() : e;
      this.record(toRequestOutcome(error), startedAt);
      throw error;
    }
  }

  private async read(response: Response): Promise<PageResponse> {
    return { status: response.status, html: await response.text() };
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
