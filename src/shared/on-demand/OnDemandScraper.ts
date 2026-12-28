import type { Site, Type } from "@/shared/args/types/args.types";
import { ApiService } from "@/shared/backend/ApiService";
import { ScraperConfigService } from "@/shared/backend/ScraperConfigService";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import type { SiteScraperI } from "@/shared/common/interfaces/SiteScraperI";
import { OnDemandRequestScraper } from "@/shared/on-demand/OnDemandRequestScraper";
import { OnDemandResultSender } from "@/shared/on-demand/OnDemandResultSender";
import type { OnDemandRequestDto } from "@/shared/on-demand/dtos/OnDemandDtos";
import { sleep } from "@/shared/common/helpers/sleep";
import { Shutdown } from "@/shared/common/utils/Shutdown";

const POLL_INTERVAL_MS = 1000;

// Pulls on-demand requests of one site and type from the backend at <site>/<type>; each site's scraper extends it
export class OnDemandScraper implements SiteScraperI {
  private path: string;
  private site: Site;
  private requestScraper: OnDemandRequestScraper;
  private apiService: ApiService;
  private configService: ScraperConfigService;
  private shutdown: Shutdown;

  constructor(
    site: Site,
    type: Type,
    runner: OnDemandRunnerI,
    requestScraper = new OnDemandRequestScraper(
      runner,
      new OnDemandResultSender(`${site}/${type}`)
    ),
    apiService = ApiService.getInstance(),
    configService = ScraperConfigService.getInstance(),
    shutdown = Shutdown.getInstance()
  ) {
    this.site = site;
    this.requestScraper = requestScraper;
    this.apiService = apiService;
    this.configService = configService;
    this.shutdown = shutdown;
    this.path = `${site}/${type}`;
  }

  async execute() {
    while (!this.shutdown.isStarted) {
      await this.scrape();
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async scrape() {
    const missing = this.configService.get().batchSize - this.requestScraper.inFlight;
    if (missing <= 0) return;

    try {
      const requests = await this.apiService.send<OnDemandRequestDto[]>(
        `${this.path}/claim?batchSize=${missing}`
      );
      requests.forEach((request) => this.requestScraper.execute(request));
    } catch (e: any) {
      console.error(`${this.site}: on-demand batch load failed`, e?.message);
    }
  }
}
