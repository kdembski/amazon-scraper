import { AmazonPdpScraper } from "@/sites/amazon/pdp/AmazonPdpScraper";
import { AmazonPlpScraper } from "@/sites/amazon/plp/AmazonPlpScraper";
import type { Site, Type } from "@/shared/args/args.types";
import { ArgsService } from "@/shared/args/ArgsService";
import { MetricsReporter } from "@/shared/metrics/MetricsReporter";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import { ProxyService } from "@/shared/http/proxy/ProxyService";
import { TokenBucketQueue } from "@/shared/http/TokenBucketQueue";
import { SiteScraper } from "@/shared/interfaces/SiteScraper";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import type { SearchInput } from "@/shared/on-demand/on-demand.types";
import { CeneoSearch } from "@/sites/ceneo/CeneoSearch";

const sites: Record<Site, Partial<Record<Type, () => SiteScraper>>> = {
  amazon: {
    pdp: () => new AmazonPdpScraper(),
    plp: () => new AmazonPlpScraper(),
  },
  ceneo: {
    search: () => {
      const runner = new SearchRunner(new CeneoSearch());
      return new OnDemandScraper("ceneo", "ceneo/searches", (input, session) =>
        runner.run(input as SearchInput, session)
      );
    },
  },
  skapiec: {},
};

export async function createScraper(): Promise<SiteScraper> {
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
  await proxyService.loadProxies();
  proxyService.start();
  return scraper;
}
