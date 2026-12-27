import type { AmazonPlpAdDto } from "@/sites/amazon/dtos/AmazonAdDtos";
import { BatchSender } from "@/shared/backend/BatchSender";

const MAX_BATCH_SIZE = 2000;

export class AmazonPlpAdSender {
  private static instance: AmazonPlpAdSender;

  constructor(
    private sender = new BatchSender<AmazonPlpAdDto>("amazon/ads", (ads) => ads, MAX_BATCH_SIZE)
  ) {}

  public static getInstance(): AmazonPlpAdSender {
    if (!AmazonPlpAdSender.instance) {
      AmazonPlpAdSender.instance = new AmazonPlpAdSender();
    }

    return AmazonPlpAdSender.instance;
  }

  add(ads: AmazonPlpAdDto[]) {
    ads.forEach((ad) => this.sender.add(ad));
  }
}
