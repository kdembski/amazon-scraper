import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SearchOffer } from "@/shared/on-demand/dtos/SearchDtos";
import { Process, spawnScraper } from "@@tests/support/e2e";

const image = "amazon-scraper-browser:live";
const root = fileURLToPath(new URL("../..", import.meta.url));

// A real Allegro listing through the allegro-search service in its own image, with a fresh profile. Needs Docker and
// a residential Polish IP; catches a DataDome change and a changed listing JSON.
describe("live Allegro search", () => {
  let scraper: Process | undefined;

  // Without a cached image the build downloads the browser
  beforeAll(async () => {
    await promisify(execFile)("docker", ["build", "-q", "-f", "Dockerfile.browser", "-t", image, "."], { cwd: root });
  }, 15 * 60 * 1000);

  afterEach(async (context) => {
    if (context.task.result?.state === "fail") console.log(scraper?.output());
    await scraper?.stop();
  });

  it("reads offers with prices and canonical links", async () => {
    scraper = await spawnScraper(
      ["-s", "allegro", "-t", "search"],
      ({ backend }) =>
        backend.onSequence("POST", "allegro/search/claim", [
          { body: [{ id: "r1", input: { query: "bosch wiertarka" } }] },
          { body: [] },
        ]),
      { image, dockerArgs: ["--shm-size", "2g"] }
    );

    const { body } = await scraper.backend.waitFor("POST", "allegro/search/batch", 2 * 60 * 1000);
    const [result] = body.results;
    expect(result).toMatchObject({ id: "r1", status: "ok" });

    const offers: SearchOffer[] = result.output.offers;
    expect(offers.length).toBeGreaterThanOrEqual(10);
    for (const { url, price } of offers) {
      expect(url).toMatch(/^https:\/\/allegro\.pl\/oferta\/\d+$/);
      expect(price).toBeGreaterThan(0);
    }
  });
});
