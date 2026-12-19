import _ from "lodash";
import { raceAbort } from "@/shared/http/abort";
import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import type { SearchPageScraper } from "@/shared/interfaces/SearchPageScraper";
import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import type { FoundProduct, SearchInput, SearchOffer, SearchOutput } from "@/shared/on-demand/on-demand.types";

export const MAX_OFFERS = 10;
const PRODUCT_TIMEOUT_MS = 5 * 1000;

// Searches every query and merges their products (the exact query alone may hit only loose matches),
// then reads the offer of each from its product page
export class SearchRunner implements OnDemandRunner {
  constructor(
    private pageScraper: SearchPageScraper,
    readonly direct = false,
    readonly maxAttempts?: number
  ) {}

  async execute({ searches }: SearchInput, client: OnDemandClient): Promise<SearchOutput> {
    const products = new Map<string, FoundProduct>();
    let error: unknown;

    for (const { query, requiredWords, excludedWords = [] } of searches) {
      let found: FoundProduct[];
      try {
        found = await this.pageScraper.search(query, client);
      } catch (e) {
        // An empty ok would make the deal check price from the model's estimate alone
        if (!products.size) throw e;
        error = e;
        break;
      }
      const matching = found.filter(
        ({ name }) => this.hasWords(name, requiredWords) && !this.hasExcludedWord(name, excludedWords)
      );
      for (const product of matching.slice(0, MAX_OFFERS)) {
        const key = product.name.toLowerCase();
        if (!products.has(key)) products.set(key, product);
      }
    }

    const results = await Promise.allSettled([...products.values()].map((product) => this.getOffer(product, client)));
    const offers = results.flatMap((result) => (result.status === "fulfilled" && result.value) || []);
    error ??= results.find((result) => result.status === "rejected")?.reason;
    if (!offers.length && error) throw error;

    return { offers };
  }

  private async getOffer({ url, offer: own, ...product }: FoundProduct, client: OnDemandClient): Promise<SearchOffer | undefined> {
    if (own) return { ...product, ...own };

    const signal = AbortSignal.timeout(PRODUCT_TIMEOUT_MS);
    const offer = await raceAbort(this.pageScraper.getOffer(url, client), signal);

    return offer && { ...product, ...offer };
  }

  // Without spaces and punctuation: shops write one code as WH-1000XM5, WH 1000XM5 or WH1000XM5
  private hasWords(name: string, words: string[]) {
    const joined = this.getTokens(name).join("");
    return words.every((word) => joined.includes(this.getTokens(word).join("")));
  }

  // Only from the start of a word, so that an accidental fragment drops nothing
  private hasExcludedWord(name: string, words: string[]) {
    const spaced = ` ${this.getTokens(name).join(" ")}`;
    return words
      .map((word) => this.getTokens(word).join(" "))
      .some((word) => word && spaced.includes(` ${word}`));
  }

  private getTokens(text: string) {
    return _.deburr(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  }
}
