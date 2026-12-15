import type { ProxySession } from "@/shared/on-demand/ProxySession";

export type OnDemandErrorCode =
  | "blocked"
  | "turnstile"
  | "captcha"
  | "timeout"
  | "network"
  | "parse_error"
  | `http_${number}`;

export type OnDemandRequest = { id: string; input: unknown };

export type OnDemandResult =
  | { id: string; status: "ok"; output: unknown }
  | { id: string; status: "failed"; error: OnDemandErrorCode };

export type PageResponse = { status: number; html: string };

export type SearchOffer = { name: string; price: number; offers?: number };
export type SearchInput = { queries: string[] };
export type SearchOutput = { offers: SearchOffer[] };

export type OnDemandRunner = (input: unknown, session: ProxySession) => Promise<unknown>;
