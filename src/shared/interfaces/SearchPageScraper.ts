import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { SearchOffer } from "@/shared/on-demand/on-demand.types";

// Offers of one query, possibly none; throws OnDemandError when the site blocks the client
export interface SearchPageScraper {
  execute(query: string, client: OnDemandClient): Promise<SearchOffer[]>;
}
