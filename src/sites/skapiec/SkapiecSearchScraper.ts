import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { SkapiecSearchPageScraper } from "@/sites/skapiec/SkapiecSearchPageScraper";

export class SkapiecSearchScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunner = new SearchRunner(new SkapiecSearchPageScraper(), true)) {
    super("skapiec", "search", runner);
  }
}
