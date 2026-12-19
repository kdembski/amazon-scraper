export type OnDemandErrorCode =
  | "blocked"
  | "turnstile"
  | "captcha"
  | "timeout"
  | "network"
  | "parse_error"
  | `http_${number}`;

export type OnDemandRequest = { id: string; input: unknown; timeoutMs?: number };

export type OnDemandResult =
  | { id: string; status: "ok"; output: unknown }
  | { id: string; status: "failed"; error: OnDemandErrorCode };

export type PageResponse = { status: number; html: string };

export type ProductOffer = { price: number; marketplace: string; url: string };
// offer: already known from the search page, so the product page is not fetched
export type FoundProduct = { name: string; url: string; image?: string; offers?: number; offer?: ProductOffer };
export type SearchOffer = Omit<FoundProduct, "url"> & ProductOffer;
export type SearchQuery = { query: string; requiredWords: string[]; excludedWords?: string[] };
export type SearchInput = { searches: SearchQuery[] };
export type SearchOutput = { offers: SearchOffer[] };

