import { BatchSender } from "@/shared/backend/BatchSender";
import type { OnDemandResultDto } from "@/shared/on-demand/dtos/OnDemandDtos";
import type { OnDemandErrorCode } from "@/shared/on-demand/types/on-demand.types";

const MAX_BATCH_SIZE = 100;
const FLUSH_INTERVAL_MS = 200;

export class OnDemandResultSender {
  constructor(
    path: string,
    private sender = new BatchSender<OnDemandResultDto>(
      `${path}/batch`,
      (results) => ({ results }),
      MAX_BATCH_SIZE,
      FLUSH_INTERVAL_MS
    )
  ) {}

  ok(id: string, output: unknown) {
    this.sender.add({ id, status: "ok", output });
  }

  failed(id: string, error: OnDemandErrorCode) {
    this.sender.add({ id, status: "failed", error });
  }
}
