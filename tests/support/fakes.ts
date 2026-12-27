import { vi } from "vitest";
import type { AmazonService } from "@/sites/amazon/shared/AmazonService";
import type { AmazonPdpResultSender } from "@/sites/amazon/pdp/AmazonPdpResultSender";
import type { AmazonPlpAdSender } from "@/sites/amazon/plp/AmazonPlpAdSender";
import type { ApiService } from "@/shared/backend/ApiService";
import type { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { AmazonCountryService } from "@/sites/amazon/pdp/AmazonCountryService";
import type { StopAt } from "@/shared/http/shared/types/http.types";
import type { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import type { AmazonAdBuildResult } from "@/sites/amazon/pdp/types/pdp.types";
import type { AmazonAdBuilderI } from "@/sites/amazon/pdp/interfaces/AmazonAdBuilderI";

export function fakeApiService() {
  const get = vi.fn();
  const send = vi.fn().mockResolvedValue(undefined);
  const service = { get, send } as unknown as ApiService;
  return { service, get, send };
}

export function fakeAmazonPdpResultSender() {
  const prices = vi.fn();
  const deleted = vi.fn();
  const service = { prices, deleted } as unknown as AmazonPdpResultSender;
  return { service, prices, deleted };
}

export function fakeAmazonPlpAdSender() {
  const add = vi.fn();
  const service = { add } as unknown as AmazonPlpAdSender;
  return { service, add };
}

export function fakeAmazonCountryService() {
  const get = vi.fn().mockResolvedValue([]);
  const start = vi.fn();
  const service = { get, start } as unknown as AmazonCountryService;
  return { service, get, start };
}

type FakeRequest = {
  url: string;
  referer: string;
  options: { proxyType?: string; stopAt?: StopAt; isCancelled?: () => boolean };
  resolve: (data: string) => void;
  reject: (e: any) => void;
};

// Records every request so a test can answer it with respond() / fail()
export function fakeAmazonService() {
  const requests: FakeRequest[] = [];
  const get = vi.fn((url: string, referer: string, options: FakeRequest["options"] = {}) => {
    return new Promise<string>((resolve, reject) => {
      requests.push({ url, referer, options, resolve, reject });
    });
  });
  const service = { get } as unknown as AmazonService;

  const respond = (index: number, data: string) => requests[index].resolve(data);
  const fail = (index: number, error: any = new Error("Network error")) => {
    requests[index].reject(error);
  };

  return { service, get, requests, respond, fail };
}

export function fakeTokenBucketQueue() {
  const queue = [] as Function[];
  const service = {
    get length() {
      return queue.length;
    },
  } as unknown as TokenBucketQueue;
  return { service, queue };
}

export function fakeScraperConfigService({ batchSize = 50, rps = 0, concurrency = 10 } = {}) {
  const get = vi.fn(() => ({ concurrency, rps, batchSize }));
  const service = { get } as unknown as ScraperConfigService;
  return { service, get };
}

export function fakeAdBuilder(result: AmazonAdBuildResult = {}) {
  const build = vi.fn(() => result);
  const buildUrl = vi.fn((country: { tld: string }, ad: { asin: string }) => ({
    url: `${country.tld}/dp/${ad.asin}`,
    referer: `${country.tld}/ref`,
  }));
  const trimHtml = vi.fn((html: string) => html);
  const builder: AmazonAdBuilderI = { trimHtml, build, buildUrl };
  return { builder, trimHtml, build, buildUrl };
}
