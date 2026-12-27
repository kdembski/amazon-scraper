import { vi } from "vitest";
import { createScraper } from "@/sites";
import { AmazonService } from "@/sites/amazon/shared/AmazonService";
import { AmazonPdpResultSender } from "@/sites/amazon/pdp/AmazonPdpResultSender";
import { AmazonPlpAdSender } from "@/sites/amazon/plp/AmazonPlpAdSender";
import { ApiService } from "@/shared/backend/ApiService";
import { AmazonCountryService } from "@/sites/amazon/pdp/AmazonCountryService";
import { MetricsReporter } from "@/shared/metrics-reporter/MetricsReporter";
import { MetricsService } from "@/shared/metrics/MetricsService";
import { ScrapingClient } from "@/shared/http/client/ScrapingClient";
import { ArgsService } from "@/shared/args/ArgsService";
import { ScraperNameResolver } from "@/shared/args/ScraperNameResolver";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { Http2SessionPool } from "@/shared/http/proxy/Http2SessionPool";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import { FakeAmazon } from "@@tests/support/fake/amazon";
import { FakeBackend } from "@@tests/support/fake/backend";
import { resetSingleton } from "@@tests/support/singleton";

const singletons = [
  ArgsService,
  ScraperNameResolver,
  ApiService,
  AmazonCountryService,
  ProxyService,
  ScrapingClient,
  TokenBucketQueue,
  AmazonService,
  AmazonPdpResultSender,
  AmazonPlpAdSender,
  MetricsService,
  MetricsReporter,
  ScraperConfigService,
  OnDemandProxyPool,
];
const argv = process.argv;

const instanceOf = <T>(singleton: { getInstance(): T }) =>
  (singleton as unknown as { instance?: T }).instance;

export type World = Awaited<ReturnType<typeof startWorld>>;

// Fake backend and Amazon behind a fake proxy, wired in through env the same
// way production configures the scraper
export async function startWorld() {
  const backend = await new FakeBackend().start();
  const amazon = await new FakeAmazon().start();
  backend
    .on("GET", "proxies", amazon.proxyLine)
    .on("GET", "scrapers/it/config", { concurrency: 10, rps: 0, batchSize: 10 });

  vi.stubEnv("API_URL", backend.url);
  vi.stubEnv("PROXY_LIST_URL", `${backend.url}/proxies`);
  vi.stubEnv("NO_DIRECT", "1");
  vi.stubEnv("NAME", "it");
  vi.stubEnv("API_TOKEN", "it-token");

  return { backend, amazon };
}

// Builds the whole object graph from fresh singletons, as index.ts does
export async function bootScraper(args: string[] = []) {
  process.argv = [argv[0], "index.ts", ...args];
  singletons.forEach(resetSingleton);

  const scraper = await createScraper();
  return { scraper, queue: TokenBucketQueue.getInstance() };
}

export async function stopWorld({ backend, amazon }: World) {
  // The queue loop reschedules itself through start(), so this ends it
  const queue = instanceOf(TokenBucketQueue);
  if (queue) queue.start = () => {};

  const proxyService = instanceOf(ProxyService) as unknown as
    | { pool: Http2SessionPool }
    | undefined;
  proxyService?.pool.retain([]);

  await Promise.all([backend.stop(), amazon.stop()]);
  singletons.forEach(resetSingleton);
  process.argv = argv;
}

export const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));
