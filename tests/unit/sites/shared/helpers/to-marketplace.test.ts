import { describe, expect, it } from "vitest";
import { toMarketplace } from "@/sites/shared/helpers/to-marketplace";

describe("toMarketplace", () => {
  it.each([
    ["amazon.pl", "amazon"],
    ["Amazon.pl", "amazon"],
    ["Allegro", "allegro"],
    ["Allegro Święta", "allegro"],
    ["Empik.com", "empik"],
    ["erli.pl", "erli"],
    ["RTV EURO AGD", "euro"],
    ["euro.com.pl", "euro"],
    ["Mediaexpert.pl", "mediaexpert"],
    ["MediaMarkt.pl", "mediamarkt"],
    ["www.kaufland.pl", "kaufland"],
    ["x-kom.pl", "xkom"],
    ["electro.pl", "electro"],
    ["electromag.pl", "other"],
    ["Monstelo", "other"],
    ["", "other"],
  ])("maps %s to %s", (shop, marketplace) => {
    expect(toMarketplace(shop)).toBe(marketplace);
  });
});
