import type { OnDemandErrorCode } from "@/shared/on-demand/on-demand.types";

export class OnDemandError extends Error {
  constructor(public code: OnDemandErrorCode) {
    super(`On-demand request failed: ${code}`);
  }
}
