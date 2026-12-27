import type { OnDemandErrorCode } from "@/shared/on-demand/types/on-demand.types";

export class OnDemandError extends Error {
  code: OnDemandErrorCode;

  constructor(code: OnDemandErrorCode) {
    super(`On-demand request failed: ${code}`);
    this.code = code;
  }
}
