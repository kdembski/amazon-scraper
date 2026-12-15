import { describe, expect, it } from "vitest";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";

describe("OnDemandError", () => {
  it("carries its code in the message", () => {
    const error = new OnDemandError("captcha");

    expect(error.code).toBe("captcha");
    expect(error.message).toBe("On-demand request failed: captcha");
  });
});
