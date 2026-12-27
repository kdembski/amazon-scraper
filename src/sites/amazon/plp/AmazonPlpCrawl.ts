import { AmazonPlpAdSender } from "@/sites/amazon/plp/AmazonPlpAdSender";
import type { AmazonPlpAdDto } from "@/sites/amazon/dtos/AmazonAdDtos";

// One run over a category: sends every ASIN to the backend once
export class AmazonPlpCrawl {
  readonly asins = new Set<string>();

  constructor(
    readonly category: string,
    private adSender = AmazonPlpAdSender.getInstance()
  ) {}

  post(ads: AmazonPlpAdDto[]) {
    const fresh = ads.filter((ad) => !this.asins.has(ad.asin));
    fresh.forEach((ad) => this.asins.add(ad.asin));
    if (fresh.length) this.adSender.add(fresh);
    return fresh.length;
  }
}
