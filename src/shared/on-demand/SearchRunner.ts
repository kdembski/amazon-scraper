import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { SearchInput, SearchOutput } from "@/shared/on-demand/on-demand.types";

export const MAX_OFFERS = 10;

// Tries the queries in order until one has offers
export class SearchRunner implements OnDemandRunner {
  constructor(private pageScraper: SearchPageScraper) {}

  async execute({ queries }: SearchInput, client: OnDemandClient): Promise<SearchOutput> {
    for (const query of queries) {
      const offers = await this.pageScraper.execute(query, client);
      if (offers.length) return { offers: offers.slice(0, MAX_OFFERS) };
    }

    return { offers: [] };
  }
}
