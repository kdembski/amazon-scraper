import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { OnDemandErrorCode } from "@/shared/on-demand/on-demand.types";
import type { RequestOutcome } from "@/shared/metrics/metrics.types";
import { toRequestOutcome } from "@/shared/metrics/toRequestOutcome";

export const toOnDemandErrorCode = (e: unknown): OnDemandErrorCode =>
  e instanceof OnDemandError ? e.code : (toRequestOutcome(e) as Exclude<RequestOutcome, "ok">);
