import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { SkapiecSearchPageScraper } from "@/sites/skapiec/SkapiecSearchPageScraper";

export class SkapiecSearchScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunnerI = new SearchRunner(new SkapiecSearchPageScraper(), true)) {
    super("skapiec", "search", runner);
  }
}
