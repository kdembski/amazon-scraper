import { AmazonPdpScraper } from "@/sites/amazon/pdp/AmazonPdpScraper";
import { AmazonPlpScraper } from "@/sites/amazon/plp/AmazonPlpScraper";
import type { Target } from "@/shared/args/args.types";
import { ArgsService } from "@/shared/args/ArgsService";
import { MetricsReporter } from "@/shared/metrics/MetricsReporter";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { TokenBucketQueue } from "@/shared/http/TokenBucketQueue";
import { SiteScraper } from "@/shared/interfaces/SiteScraper";

const scrapers: Record<Target, () => SiteScraper> = {
  pdp: () => new AmazonPdpScraper(),
  plp: () => new AmazonPlpScraper(),
};

export async function createScraper(): Promise<SiteScraper> {
  const target = ArgsService.getInstance().getTargetFlag();
  TokenBucketQueue.getInstance().start();

  const configService = ScraperConfigService.getInstance();
  await configService.load();
  configService.start();

  const scraper = scrapers[target]();
  MetricsReporter.getInstance().start(scraper.site, target);
  const proxyService = ProxyService.getInstance();
  await proxyService.loadProxies();
  proxyService.start();
  return scraper;
}
