import type { OnDemandClient } from "@/shared/on-demand/OnDemandClient";

// One attempt of an on-demand request; throws OnDemandError when the site blocks the client
export interface OnDemandRunner {
  execute(input: unknown, client: OnDemandClient): Promise<unknown>;
}
