import { AmazonPlpAdSender } from "@/sites/amazon/plp/AmazonPlpAdSender";
import type { AmazonPlpAd } from "@/sites/amazon/amazon.types";

// One run over a category: sends every ASIN to the backend once
export class AmazonPlpCrawl {
  readonly asins = new Set<string>();

  constructor(
    readonly category: string,
    private adSender = AmazonPlpAdSender.getInstance()
  ) {}

  post(ads: AmazonPlpAd[]) {
    const fresh = ads.filter((ad) => !this.asins.has(ad.asin));
    fresh.forEach((ad) => this.asins.add(ad.asin));
    if (fresh.length) this.adSender.add(fresh);
    return fresh.length;
  }
}
