import _ from "lodash";
import { AmazonPlpBuilder } from "@/sites/amazon/plp/AmazonPlpBuilder";
import { AmazonPlpCrawl } from "@/sites/amazon/plp/AmazonPlpCrawl";
import { AmazonPlpPageFetcher } from "@/sites/amazon/plp/AmazonPlpPageFetcher";
import { AmazonPriceRange } from "@/sites/amazon/plp/AmazonPriceRange";
import { MetricsService } from "@/shared/metrics/MetricsService";
import type { ItemOutcome } from "@/sites/amazon/shared/types/amazon.types";

// Amazon shows at most this many pages of a search, a range with as many is cut off
const MAX_PAGES = 400;

const SEEDS = [
  "-999",
  "1000-1999",
  "2000-2999",
  "3000-3999",
  "4000-4999",
  "5000-7499",
  "7500-9999",
  "10000-14999",
  "15000-19999",
  "20000-29999",
  "30000-39999",
  "40000-49999",
  "50000-74999",
  "75000-99999",
  "100000-149999",
  "150000-199999",
  "200000-299999",
  "300000-499999",
  "500000-",
].map((range) => AmazonPriceRange.parse(range));

export class AmazonPlpPageScraper {
  private lastPages = new Map<string, number>();
  private fetcher: AmazonPlpPageFetcher;
  private builder: AmazonPlpBuilder;
  private metricsService: MetricsService;

  constructor(
    fetcher = new AmazonPlpPageFetcher(),
    builder = new AmazonPlpBuilder(),
    metricsService = MetricsService.getInstance()
  ) {
    this.fetcher = fetcher;
    this.builder = builder;
    this.metricsService = metricsService;
  }

  async execute(crawl: AmazonPlpCrawl) {
    await Promise.all(SEEDS.map((range) => this.scrapeRange(crawl, range)));
  }

  private async scrapeRange(crawl: AmazonPlpCrawl, range: AmazonPriceRange) {
    const halves = range.split();
    if (halves && this.isStillSplit(crawl, range, halves)) {
      await this.scrapeHalves(crawl, halves);
      return;
    }

    const key = this.getKey(crawl, range);
    const first = await this.scrapePage(crawl, range, 1);
    if (first) this.lastPages.set(key, first.lastPage);

    const lastPage = this.lastPages.get(key);
    if (lastPage === undefined) return;

    if (halves && lastPage >= MAX_PAGES) {
      await this.scrapeHalves(crawl, halves);
      return;
    }

    for (let number = 2; number <= lastPage; number++) {
      await this.scrapePage(crawl, range, number);
    }
  }

  // Split in an earlier run and its halves still hold 400 pages together
  private isStillSplit(crawl: AmazonPlpCrawl, range: AmazonPriceRange, halves: AmazonPriceRange[]) {
    const lastPage = this.lastPages.get(this.getKey(crawl, range)) ?? 0;
    if (lastPage < MAX_PAGES) return false;

    const halvesPages = _.sumBy(halves, (half) => this.lastPages.get(this.getKey(crawl, half)) ?? MAX_PAGES);
    return halvesPages >= MAX_PAGES;
  }

  private async scrapeHalves(crawl: AmazonPlpCrawl, halves: AmazonPriceRange[]) {
    await Promise.all(halves.map((half) => this.scrapeRange(crawl, half)));
  }

  private getKey(crawl: AmazonPlpCrawl, range: AmazonPriceRange) {
    return `${crawl.category}:${range.toFilter()}`;
  }

  private async scrapePage(crawl: AmazonPlpCrawl, range: AmazonPriceRange, number: number) {
    const page = number > 1 ? `&page=${number}` : "";
    const url = `pl/s?i=${crawl.category}&rh=${range.toFilter()}&s=date-desc-rank${page}`;
    const referer = `pl/b?node=${Math.floor(Math.random() * 100000000000)}`;

    const result = await this.fetcher.fetch({
      url,
      referer,
      build: (document) => this.builder.build(document, crawl.category),
      stopAt: this.builder.stopAt,
    });
    if (!result.page) {
      this.countItem("given_up", result.failed);
      return;
    }

    this.countItem(result.page.ads.length ? "data" : "no_data", result.failed + 1);
    crawl.post(result.page.ads);
    return result.page;
  }

  private countItem(outcome: ItemOutcome, attempts: number) {
    const labels = { country: "pl", outcome };
    this.metricsService.increment("items", labels);
    this.metricsService.increment("item_attempts", labels, attempts);
  }
}
