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
import { AmazonDetailsRunner } from "@/sites/amazon/details/AmazonDetailsRunner";
import type { AmazonDetailsInput } from "@/sites/amazon/details/details.types";
import { CeneoSearch } from "@/sites/ceneo/CeneoSearch";
import { SkapiecSearch } from "@/sites/skapiec/SkapiecSearch";
import type { SearchSite } from "@/shared/interfaces/SearchSite";

const createSearchScraper = (site: Site, search: SearchSite) => {
  const runner = new SearchRunner(search);
  return new OnDemandScraper(site, `${site}/searches`, (input, session) =>
    runner.run(input as SearchInput, session)
  );
};

const sites: Record<Site, Partial<Record<Type, () => SiteScraper>>> = {
  amazon: {
    pdp: () => new AmazonPdpScraper(),
    plp: () => new AmazonPlpScraper(),
    details: () => {
      const runner = new AmazonDetailsRunner();
      return new OnDemandScraper("amazon", "amazon/products", (input, session) =>
        runner.run(input as AmazonDetailsInput, session)
      );
    },
  },
  ceneo: { search: () => createSearchScraper("ceneo", new CeneoSearch()) },
  skapiec: { search: () => createSearchScraper("skapiec", new SkapiecSearch()) },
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
