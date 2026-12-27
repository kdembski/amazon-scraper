import type { AmazonPlpAdDto } from "@/sites/amazon/plp/dtos/AmazonPlpAdDtos";
import { BatchSender } from "@/shared/backend/BatchSender";

const MAX_BATCH_SIZE = 2000;

export class AmazonPlpAdSender {
  private static instance: AmazonPlpAdSender;
  private sender: BatchSender<AmazonPlpAdDto>;

  constructor(
    sender = new BatchSender<AmazonPlpAdDto>("amazon/ads", (ads) => ads, MAX_BATCH_SIZE)
  ) {
    this.sender = sender;
  }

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
