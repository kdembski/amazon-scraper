export type OnDemandErrorCode =
  | "blocked"
  | "turnstile"
  | "captcha"
  | "timeout"
  | "network"
  | "parse_error"
  | `http_${number}`;

// A site page and an unlock attempt
export type OnDemandResponseOutcome = "data" | "no_data" | "captcha" | "blocked" | "turnstile";
export type UnlockOutcome = "ok" | "failed";

export type PageResponse = { status: number; html: string };

export type ProductOffer = { price: number; marketplace: string; url: string };
export type ProductParameter = { name: string; values: string[] };
export type ProductRating = { average: number; count: number };
export type FoundProduct = {
  name: string;
  url: string;
  image?: string;
  additionalImages?: string[];
  rating?: ProductRating;
  recentlyBought?: number;
  offerCount?: number;
  parameters?: ProductParameter[];
  // Already known from the search page, so the product page is not fetched
  offer?: ProductOffer;
};
