import { raceAbort } from "@/shared/http/shared/helpers/abort";
import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import type { SearchPageScraperI } from "@/shared/on-demand/interfaces/SearchPageScraperI";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { SearchInputDto, SearchOffer, SearchOutputDto } from "@/shared/on-demand/dtos/SearchDtos";
import type { FoundProduct } from "@/shared/on-demand/types/on-demand.types";

const PRODUCT_TIMEOUT_MS = 5 * 1000;

// Searches the query and reads the offer of every product found from its product page; the backend's model filters
export class SearchRunner implements OnDemandRunnerI {
  private pageScraper: SearchPageScraperI;
  readonly direct: boolean;
  readonly maxAttempts?: number;

  constructor(pageScraper: SearchPageScraperI, direct = false, maxAttempts?: number) {
    this.pageScraper = pageScraper;
    this.direct = direct;
    this.maxAttempts = maxAttempts;
  }

  async execute({ query }: SearchInputDto, client: OnDemandClient): Promise<SearchOutputDto> {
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
    const offer = await raceAbort(this.pageScraper.getOffer(url, client, signal), signal);

    return offer && { ...product, ...offer };
  }
}
