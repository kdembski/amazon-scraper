import _ from "lodash";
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

  async execute({ searches }: SearchInput, client: OnDemandClient): Promise<SearchOutput> {
    const offers = new Map<string, SearchOffer>();

    for (const { query, requiredWords } of searches) {
      let found: SearchOffer[];
      try {
        found = await this.pageScraper.execute(query, client);
      } catch (e) {
        // An empty ok would make the deal check price from the model's estimate alone
        if (!offers.size) throw e;
        break;
      }
      const matching = found.filter((offer) => this.hasWords(offer.name, requiredWords));
      for (const offer of matching.slice(0, MAX_OFFERS)) {
        const key = offer.name.toLowerCase();
        if (!offers.has(key)) offers.set(key, offer);
      }
    }

    return { offers: [...offers.values()] };
  }

  private hasWords(name: string, words: string[]) {
    const normalized = this.normalize(name);
    return words.every((word) => normalized.includes(this.normalize(word)));
  }

  private normalize(text: string) {
    return _.deburr(text).toLowerCase();
  }
}
