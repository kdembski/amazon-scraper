export type AmazonDetailsFact = { name: string; value: string };

export type AmazonDetailsPage = {
  facts: AmazonDetailsFact[];
  texts: string[];
  byline: string;
  used: boolean;
  // Has facts of a full detail section, not only of the summary a truncated page keeps
  detailed: boolean;
};
