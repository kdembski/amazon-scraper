import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { CeneoSearchPageScraper } from "@/sites/ceneo/CeneoSearchPageScraper";

export class CeneoSearchScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunnerI = new SearchRunner(new CeneoSearchPageScraper())) {
    super("ceneo", "search", runner);
  }
}
