export type AmazonPdpResultDto = { id: number; prices?: AmazonPdpPrice[]; missingRouteIds?: number[] };

export interface AmazonPdpPrice {
  adId: number;
  countryId: number;
  value?: number;
  shippedByAmazon: boolean;
}
