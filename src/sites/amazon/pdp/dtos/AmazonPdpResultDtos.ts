export type AmazonPdpResultDto = { id: number; prices?: AmazonPdpPrice[]; missingRouteIds?: number[] };

export interface AmazonPdpPrice {
  countryId: number;
  value?: number;
  shippedByAmazon: boolean;
}
