import type { OnDemandErrorCode } from "@/shared/on-demand/types/on-demand.types";

export type OnDemandRequestDto = { id: string; input: unknown; timeoutMs?: number };

export type OnDemandResultDto =
  | { id: string; status: "ok"; output: unknown }
  | { id: string; status: "failed"; error: OnDemandErrorCode };
