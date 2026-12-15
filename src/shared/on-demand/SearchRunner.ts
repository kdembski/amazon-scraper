import type { SearchSite } from "@/shared/interfaces/SearchSite";
import type { ProxySession } from "@/shared/on-demand/ProxySession";
import type { SearchInput, SearchOutput } from "@/shared/on-demand/on-demand.types";

export const MAX_OFFERS = 10;

// Tries the queries in order until one has offers
export class SearchRunner {
  constructor(private site: SearchSite) {}

  async run({ queries }: SearchInput, session: ProxySession): Promise<SearchOutput> {
    for (const query of queries) {
      const offers = await this.site.search(query, session);
      if (offers.length) return { offers: offers.slice(0, MAX_OFFERS) };
    }

    return { offers: [] };
  }
}
