import type { AmazonPdpPrice, AmazonPdpResultDto } from "@/sites/amazon/pdp/dtos/AmazonPdpResultDtos";
import { BatchSender } from "@/shared/backend/BatchSender";

const MAX_BATCH_SIZE = 1000;

export class AmazonPdpResultSender {
  private static instance: AmazonPdpResultSender;
  private sender: BatchSender<AmazonPdpResultDto>;

  constructor(
    sender = new BatchSender<AmazonPdpResultDto>(
      "amazon/ads/batch",
      AmazonPdpResultSender.toBody,
      MAX_BATCH_SIZE
    )
  ) {
    this.sender = sender;
  }

  public static getInstance(): AmazonPdpResultSender {
    if (!AmazonPdpResultSender.instance) {
      AmazonPdpResultSender.instance = new AmazonPdpResultSender();
    }

    return AmazonPdpResultSender.instance;
  }

  static toBody(results: AmazonPdpResultDto[]) {
    return {
      prices: results
        .filter((result) => result.prices)
        .map(({ id, prices, missingRouteIds }) => ({ id, prices, missingRouteIds })),
      deleted: results.filter((result) => !result.prices).map((result) => result.id),
    };
  }

  prices(id: number, prices: AmazonPdpPrice[], missingRouteIds: number[] = []) {
    this.sender.add({ id, prices, missingRouteIds });
  }

  deleted(id: number) {
    this.sender.add({ id });
  }
}
