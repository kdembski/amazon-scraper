import { beforeAll, describe, expect, it, vi } from "vitest";
import { OnDemandClient } from "@/shared/on-demand/OnDemandClient";
import { AmazonDetailsPageScraper } from "@/sites/amazon/details/AmazonDetailsPageScraper";
import type { AmazonDetailsOutputDto } from "@/sites/amazon/details/dtos/AmazonDetailsDtos";

// Real amazon.pl product pages over the machine's own IP, as the details runner fetches them on the server.
// Catches section ids that changed silently: it checks that the attributes are still found, not exact values.
// Captchas and blocks are skipped; a test fails only if nothing got through at all.

vi.mock("cron", async () => (await import("@@tests/support/cron")).cronModule);

const list = (value: string | undefined, fallback: string[]) =>
  value ? value.split(",").map((item) => item.trim()) : fallback;

// Batteries and an iPhone with variants (twister), headphones, a laptop with a used offer next to the new one,
// clothing with the product facts grid, a part sold used only (its offer may change), a book
const asins = list(process.env.LIVE_DETAILS_ASINS, [
  "B00LH3DMUO",
  "B0CHXP4DN5",
  "B06VWPCYFD",
  "B0CNNGB946",
  "B005B2Z5KM",
  "B0028YML1W",
  "1073051579",
]);

type Result = { asin: string; output?: AmazonDetailsOutputDto; error?: string };

describe("live Amazon details", () => {
  const runner = new AmazonDetailsPageScraper();
  let results: Result[];

  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    results = [];
    for (const asin of asins) {
      try {
        results.push({ asin, output: await runner.execute({ asin, tld: "pl" }, new OnDemandClient()) });
      } catch (e) {
        results.push({ asin, error: (e as Error).message });
      }
    }
    console.info(results.map(({ asin, output, error }) => `${asin} ${error ?? JSON.stringify(output)}`).join("\n"));
  });

  it("reads the attributes of the product pages", () => {
    const outputs = results.flatMap(({ output }) => (output ? [output] : []));

    expect(outputs.length, "every request was blocked").toBeGreaterThan(0);
    expect(outputs.every((output) => output.other), "a page without other facts").toBe(true);
    // The book has no brand or model
    expect(outputs.filter((output) => output.brand).length).toBeGreaterThanOrEqual((outputs.length - 1) * 0.8);
    expect(outputs.filter((output) => output.model).length).toBeGreaterThanOrEqual((outputs.length - 1) * 0.6);
    expect(outputs.some((output) => output.quantity), "no quantity").toBe(true);
  });
});
