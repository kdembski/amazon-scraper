import type { OnDemandRunner } from "@/shared/interfaces/OnDemandRunner";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { AmazonDetailsPageScraper } from "@/sites/amazon/details/AmazonDetailsPageScraper";

export class AmazonDetailsScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunner = new AmazonDetailsPageScraper()) {
    super("amazon", "amazon/products", runner);
  }
}
