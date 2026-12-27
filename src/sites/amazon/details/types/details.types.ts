export type AmazonDetailsFact = { name: string; value: string };

export type AmazonDetailsPage = {
  facts: AmazonDetailsFact[];
  texts: string[];
  byline: string;
  used: boolean;
};
