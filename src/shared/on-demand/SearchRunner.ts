import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { SearchInput, SearchOffer, SearchOutput } from "@/shared/on-demand/on-demand.types";

export const MAX_OFFERS = 10;

// Searches every query and merges their offers: the exact query alone may hit only loose matches
export class SearchRunner implements OnDemandRunner {
  constructor(
    private pageScraper: SearchPageScraper,
    readonly direct = false
  ) {}

  async execute({ queries }: SearchInput, client: OnDemandClient): Promise<SearchOutput> {
    const offers = new Map<string, SearchOffer>();

    for (const query of queries) {
      let found: SearchOffer[];
      try {
        found = await this.pageScraper.execute(query, client);
      } catch (e) {
        // An empty ok would make the deal check price from the model's estimate alone
        if (!offers.size) throw e;
        break;
      }
      for (const offer of found.slice(0, MAX_OFFERS)) {
        const key = offer.name.toLowerCase();
        if (!offers.has(key)) offers.set(key, offer);
      }
    }

    return { offers: [...offers.values()] };
  }
}
