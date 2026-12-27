import { describe, expect, it } from "vitest";
import { OnDemandError } from "@/shared/on-demand/OnDemandError";
import { toOnDemandErrorCode } from "@/shared/on-demand/helpers/to-on-demand-error-code";
import { HttpStatusError } from "@/shared/http/shared/HttpStatusError";
import { timedOut } from "@/shared/http/shared/helpers/abort";

describe("toOnDemandErrorCode", () => {
  it("maps an OnDemandError to its code", () => {
    expect(toOnDemandErrorCode(new OnDemandError("turnstile"))).toBe("turnstile");
  });

  it("maps a status error", () => {
    expect(toOnDemandErrorCode(new HttpStatusError(503))).toBe("http_503");
  });

  it("maps a timeout", () => {
    expect(toOnDemandErrorCode(timedOut())).toBe("timeout");
  });

  it("maps anything else to network", () => {
    expect(toOnDemandErrorCode(new Error("x"))).toBe("network");
  });
});
