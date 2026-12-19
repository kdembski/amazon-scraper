import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { SearchRunner } from "@/shared/on-demand/SearchRunner";
import { AllegroSearchPageScraper } from "@/sites/allegro/AllegroSearchPageScraper";

// One attempt: a retry would only hit the same browser again
export class AllegroSearchScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunner = new SearchRunner(new AllegroSearchPageScraper(), true, 1)) {
    super("allegro", "search", runner);
  }
}
