import { afterAll, describe, expect, it } from "vitest";
import { AllegroBrowser } from "@/sites/allegro/AllegroBrowser";
import { AllegroSearchPageScraper } from "@/sites/allegro/AllegroSearchPageScraper";

// A real Allegro listing through the real browser, as the allegro-search service reads it. Run it inside the
// browser image on a residential Polish IP; catches a DataDome change and a changed listing JSON.

describe("live Allegro search", () => {
  const browser = new AllegroBrowser(undefined, undefined, undefined, { ...process.env, ALLEGRO_PROFILE_DIR: "/tmp/allegro-live" });
  const scraper = new AllegroSearchPageScraper(browser);

  afterAll(() => browser.reset());

  it("reads offers with prices and canonical links", async () => {
    const products = await scraper.search("bosch wiertarka");

    expect(products.length).toBeGreaterThanOrEqual(10);
    for (const { url, offer } of products) {
      expect(url).toMatch(/^https:\/\/allegro\.pl\/oferta\/\d+$/);
      expect(offer?.price).toBeGreaterThan(0);
    }
  });
});
