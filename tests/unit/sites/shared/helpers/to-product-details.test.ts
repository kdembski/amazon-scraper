import { describe, expect, it } from "vitest";
import { toProductDetails } from "@/sites/shared/helpers/to-product-details";

describe("toProductDetails", () => {
  it("keeps the known details", () => {
    const parameters = [{ name: "Kolor", values: ["czarny"] }];

    expect(
      toProductDetails({ additionalImages: ["/1"], average: 4.5, count: 6, recentlyBought: 2, offerCount: 3, parameters })
    ).toEqual({ additionalImages: ["/1"], rating: { average: 4.5, count: 6 }, recentlyBought: 2, offerCount: 3, parameters });
  });

  it("leaves out missing, zero, unreadable and empty details", () => {
    const details = toProductDetails({ additionalImages: [], average: 4.5, count: 0, recentlyBought: NaN, parameters: [] });

    expect(Object.keys(details)).toEqual([]);
  });
});
