export type AmazonDetailsInputDto = { asin: string; tld: string };

export type AmazonDetailsOutputDto = {
  brand: string | null;
  model: string | null;
  quantity: number | null;
  used: boolean;
  color: string | null;
  size: string | null;
  weight: string | null;
  capacity: string | null;
  gtin: string | null;
  other: string;
};
