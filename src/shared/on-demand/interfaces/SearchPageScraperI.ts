import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { FoundProduct, ProductOffer } from "@/shared/on-demand/types/on-demand.types";

// Both throw OnDemandError when the site blocks the client
export interface SearchPageScraperI {
  // Products of one query, possibly none
  search(query: string, client: OnDemandClient): Promise<FoundProduct[]>;
  // The offer to send from a product page; undefined when none is wanted
  getOffer(url: string, client: OnDemandClient): Promise<ProductOffer | undefined>;
}
