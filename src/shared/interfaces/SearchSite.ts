import type { ProxySession } from "@/shared/on-demand/ProxySession";
import type { SearchOffer } from "@/shared/on-demand/on-demand.types";

// Offers of one query, possibly none; throws OnDemandError when the site blocks the session
export interface SearchSite {
  search(query: string, session: ProxySession): Promise<SearchOffer[]>;
}
