import type { OnDemandRunnerI } from "@/shared/on-demand/interfaces/OnDemandRunnerI";
import { OnDemandScraper } from "@/shared/on-demand/OnDemandScraper";
import { AmazonDetailsPageScraper } from "@/sites/amazon/details/AmazonDetailsPageScraper";

export class AmazonDetailsScraper extends OnDemandScraper {
  constructor(runner: OnDemandRunnerI = new AmazonDetailsPageScraper()) {
    super("amazon", "details", runner);
  }
}
