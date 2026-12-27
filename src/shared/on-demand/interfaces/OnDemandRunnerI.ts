import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";

// One attempt of an on-demand request; throws OnDemandError when the site blocks the client
export interface OnDemandRunnerI {
  // Clients without a proxy, over the server's own IP
  direct?: boolean;
  // Attempts per request; default ON_DEMAND_MAX_ATTEMPTS
  maxAttempts?: number;

  execute(input: unknown, client: OnDemandClient): Promise<unknown>;
}
