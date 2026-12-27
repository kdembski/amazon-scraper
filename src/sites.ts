import { AmazonPdpScraper } from "@/sites/amazon/pdp/AmazonPdpScraper";
import { AmazonPlpScraper } from "@/sites/amazon/plp/AmazonPlpScraper";
import type { Site, Type } from "@/shared/args/types/args.types";
import { ArgsService } from "@/shared/args/ArgsService";
import { MetricsReporter } from "@/shared/metrics-reporter/MetricsReporter";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { TokenBucketQueue } from "@/shared/http/client/TokenBucketQueue";
import type { SiteScraperI } from "@/shared/common/interfaces/SiteScraperI";
import { AmazonDetailsScraper } from "@/sites/amazon/details/AmazonDetailsScraper";
import { CeneoSearchScraper } from "@/sites/ceneo/CeneoSearchScraper";
import { SkapiecSearchScraper } from "@/sites/skapiec/SkapiecSearchScraper";
import { AllegroSearchScraper } from "@/sites/allegro/AllegroSearchScraper";

const sites: Record<Site, Partial<Record<Type, () => SiteScraperI>>> = {
  amazon: {
    pdp: () => new AmazonPdpScraper(),
    plp: () => new AmazonPlpScraper(),
    details: () => new AmazonDetailsScraper(),
  },
  ceneo: { search: () => new CeneoSearchScraper() },
  skapiec: { search: () => new SkapiecSearchScraper() },
  allegro: { search: () => new AllegroSearchScraper() },
};

export async function createScraper(): Promise<SiteScraperI> {
  const args = ArgsService.getInstance();
  const site = args.getSiteFlag();
  const type = args.getTypeFlag();
  const create = sites[site][type];
  if (!create) throw new Error(`Unknown type ${type} for site ${site}`);

  TokenBucketQueue.getInstance().start();

  const configService = ScraperConfigService.getInstance();
  await configService.load();
  configService.start();

  const scraper = create();
  MetricsReporter.getInstance().start(scraper.site, type);
  const proxyService = ProxyService.getInstance();
  await proxyService.load();
  proxyService.start();
  return scraper;
}
