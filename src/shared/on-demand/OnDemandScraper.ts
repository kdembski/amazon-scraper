import type { Site, Type } from "@/shared/args/types/args.types";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunnerI } from "@/shared/interfaces/OnDemandRunnerI";
import type { SiteScraperI } from "@/shared/interfaces/SiteScraperI";
import { OnDemandProxyPool } from "@/shared/on-demand/OnDemandProxyPool";
import { OnDemandRequestScraper } from "@/shared/on-demand/OnDemandRequestScraper";
import { OnDemandResultSender } from "@/shared/on-demand/OnDemandResultSender";
import type { OnDemandRequestDto } from "@/shared/on-demand/dtos/OnDemandDtos";
import { sleep } from "@/shared/helpers/sleep";

const POLL_INTERVAL_MS = 1000;

// Pulls on-demand requests of one site and type from the backend at <site>/<type>; each site's scraper extends it
export class OnDemandScraper implements SiteScraperI {
  private path: string;

  constructor(
    public site: Site,
    type: Type,
    runner: OnDemandRunnerI,
    private requestScraper = new OnDemandRequestScraper(
      runner,
      new OnDemandResultSender(`${site}/${type}`)
    ),
    private pool = OnDemandProxyPool.getInstance(),
    private apiService = ApiService.getInstance(),
    private configService = ScraperConfigService.getInstance()
  ) {
    this.path = `${site}/${type}`;
  }

  async execute() {
    await this.pool.load();
    this.pool.start();

    while (true) {
      await this.scrape();
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async scrape() {
    const missing = this.configService.get().batchSize - this.requestScraper.inFlight;
    if (missing <= 0) return;

    try {
      const requests = await this.apiService.get<OnDemandRequestDto[]>(
        `${this.path}/scrap?batchSize=${missing}`
      );
      requests.forEach((request) => this.requestScraper.execute(request));
    } catch (e: any) {
      console.error(`${this.site}: on-demand batch load failed`, e?.message);
    }
  }
}
