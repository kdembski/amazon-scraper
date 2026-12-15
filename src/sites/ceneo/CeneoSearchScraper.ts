import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { CeneoSearchPageScraper } from "@/sites/ceneo/CeneoSearchPageScraper";

export class CeneoSearchScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunner = new SearchRunner(new CeneoSearchPageScraper())) {
    super("ceneo", "search", runner);
  }
}
