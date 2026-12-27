import { describe, expect, it } from "vitest";
import { toSearchQuery } from "@/shared/on-demand/helpers/to-search-query";

describe("toSearchQuery", () => {
  it("encodes the words and joins them with +", () => {
    expect(toSearchQuery(" Disguise strój  3-4 lata ")).toBe("Disguise+str%C3%B3j+3-4+lata");
  });

  it("encodes reserved characters inside a word", () => {
    expect(toSearchQuery("A&B 50%")).toBe("A%26B+50%25");
  });
});
