export interface AmazonAdDto {
  id: number;
  asin: string;
  skipRouteIds?: number[];
}

export interface AmazonPlpAdDto {
  asin: string;
  name: string;
  image: string;
  categoryName: string;
}
