import type { ItemOutcome } from "@/shared/metrics/types/metrics.types";

// Result of one route of a country: final, or "fallback" to its next route
export type AmazonCountryOutcome = ItemOutcome | "fallback";

export interface AmazonAdBuildResult {
  price?: number;
  shippedByAmazon?: boolean;
  // False when the response is not the page we requested (e.g. bot challenge)
  isValid?: boolean;
}
