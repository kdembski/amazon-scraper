export type AmazonDetailsInput = { asin: string; tld: string };

export type AmazonDetailsFact = { name: string; value: string };

export type AmazonDetailsPage = {
  facts: AmazonDetailsFact[];
  texts: string[];
  byline: string;
  used: boolean;
};

export type AmazonDetailsOutput = {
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
