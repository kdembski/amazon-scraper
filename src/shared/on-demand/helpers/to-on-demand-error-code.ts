import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import type { OnDemandErrorCode } from "@/shared/on-demand/types/on-demand.types";
import type { RequestOutcome } from "@/shared/metrics/types/metrics.types";
import { toRequestOutcome } from "@/shared/metrics/helpers/to-request-outcome";

export const toOnDemandErrorCode = (e: unknown): OnDemandErrorCode =>
  e instanceof OnDemandError ? e.code : (toRequestOutcome(e) as Exclude<RequestOutcome, "ok">);
