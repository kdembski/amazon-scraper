import { describe, expect, it } from "vitest";
import { toRedirectUrl } from "@/shared/http/shared/helpers/to-redirect-url";

const from = new URL("https://www.amazon.de/a?b=1");
const redirect = (location?: string) => ({ status: 302, headers: { location } });

describe("toRedirectUrl", () => {
  it("resolves a relative location", () => {
    expect(toRedirectUrl(redirect("/c"), from, 4).href).toBe("https://www.amazon.de/c");
  });

  it.each([
    ["another host", "https://www.amazon.fr/", 0],
    ["no location", undefined, 0],
    ["the sixth hop", "/c", 5],
  ])("throws the status for %s", (_name, location, hops) => {
    expect(() => toRedirectUrl(redirect(location), from, hops)).toThrow(expect.objectContaining({ status: 302 }));
  });
});
