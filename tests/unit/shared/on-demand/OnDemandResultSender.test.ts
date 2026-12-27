import { describe, expect, it, vi } from "vitest";
import { OnDemandResultSender } from "@/shared/on-demand/OnDemandResultSender";
import type { BatchSender } from "@/shared/backend/BatchSender";
import type { OnDemandResultDto } from "@/shared/on-demand/dtos/OnDemandDtos";

const setup = () => {
  const sender = { add: vi.fn() };
  return { sender, resultSender: new OnDemandResultSender("ceneo/search", sender as unknown as BatchSender<OnDemandResultDto>) };
};

describe("OnDemandResultSender", () => {
  it("adds an ok result with the output", () => {
    const { sender, resultSender } = setup();

    resultSender.ok("r1", { offers: [] });

    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "ok", output: { offers: [] } });
  });

  it("adds a failed result with the error code", () => {
    const { sender, resultSender } = setup();

    resultSender.failed("r1", "turnstile");

    expect(sender.add).toHaveBeenCalledWith({ id: "r1", status: "failed", error: "turnstile" });
  });
});
