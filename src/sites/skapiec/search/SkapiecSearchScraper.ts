import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { SkapiecSearchPageScraper } from "@/sites/skapiec/search/SkapiecSearchPageScraper";

export class SkapiecSearchScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunner = new SearchRunner(new SkapiecSearchPageScraper())) {
    super("skapiec", "skapiec/searches", runner);
  }
}
