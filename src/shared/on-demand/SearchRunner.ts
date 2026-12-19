import { raceAbort } from "@/shared/http/abort";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { FoundProduct, SearchInput, SearchOffer, SearchOutput } from "@/shared/on-demand/on-demand.types";

const PRODUCT_TIMEOUT_MS = 5 * 1000;

// Searches the query and reads the offer of every product found from its product page; the backend's model filters
export class SearchRunner implements OnDemandRunner {
  constructor(
    private pageScraper: SearchPageScraper,
    readonly direct = false,
    readonly maxAttempts?: number
  ) {}

  async execute({ query }: SearchInput, client: OnDemandClient): Promise<SearchOutput> {
    const products = await this.pageScraper.search(query, client);

    const results = await Promise.allSettled(products.map((product) => this.getOffer(product, client)));
    const offers = results.flatMap((result) => (result.status === "fulfilled" && result.value) || []);
    const error = results.find((result) => result.status === "rejected")?.reason;
    if (!offers.length && error) throw error;

    return { offers };
  }

  private async getOffer({ url, offer: own, ...product }: FoundProduct, client: OnDemandClient): Promise<SearchOffer | undefined> {
    if (own) return { ...product, ...own };

    const signal = AbortSignal.timeout(PRODUCT_TIMEOUT_MS);
    const offer = await raceAbort(this.pageScraper.getOffer(url, client), signal);

    return offer && { ...product, ...offer };
  }
}
