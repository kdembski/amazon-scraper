import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ON_DEMAND_MAX_ATTEMPTS } from "@/shared/on-demand/OnDemandRequestScraper";
import { cronJobs } from "@@tests/support/cron";
import { FakeSites } from "@@tests/support/fake/sites";
import { captchaPage } from "@@tests/support/html";
import { bootScraper, startWorld, stopWorld, World } from "@@tests/support/integration";

const ceneoBlockPage = '<form><input name="__RequestVerificationToken" value="tok"></form>';
const ceneoResults =
  '<div class="cat-prod-row" data-productid="1" data-productminprice="313.41"><strong class="cat-prod-row__name">Transcend SDXC 128GB</strong></div>';
const ceneoProduct =
  '<li class="product-offers__list__item"><a class="store-logo go-to-shop" href="/Click/Offer/?e=x"><img alt="allegro.pl"></a><div class="product-offer__product__price"><span class="price">320,50</span></div></li>';
const skapiecProduct =
  '<div class="product-offer"><a class="product-offer__link" href="https://www.skapiec.pl/site/red/1/1/1"></a><div class="product-offer__logo_and_rating__logo"><img alt="Empik.com"></div><span class="product-offer__pricing-and-cta__price">125,00 zł</span></div>';
const skapiecResults = `<script type="application/ld+json">${JSON.stringify({
  "@type": "ItemList",
  numberOfItems: 1,
  itemListElement: [
    { item: { "@type": "Product", name: "Lexar 128GB", url: "https://www.skapiec.pl/site/cat/1/comp/1", offers: { lowPrice: 121, priceCurrency: "PLN", offerCount: 4 } } },
  ],
})}</script>`;
const amazonProduct =
  '<span id="productTitle">Transcend</span><div id="prodDetails"><table><tr><th>Marka</th><td>Transcend</td></tr><tr><th>Typ</th><td>MLC</td></tr></table></div>';

describe("On-demand", () => {
  let world: World;
  let sites: FakeSites;

  beforeEach(async () => {
    world = await startWorld();
    sites = await new FakeSites().start();
    world.backend.on("GET", "proxies", sites.proxyLine);
  });

  afterEach(async () => {
    await sites.stop();
    await stopWorld(world);
  });

  const serve = (path: string, input: unknown) =>
    world.backend.onSequence("POST", `${path}/claim`, [{ body: [{ id: "r1", input }] }, { body: [] }]);

  const run = async (site: string, type: string) => {
    const { scraper } = await bootScraper(["-s", site, "-t", type]);
    void scraper.execute();
  };

  it("serves a Ceneo search through the unlock", async () => {
    let unlocked = false;
    sites.respond(({ method, url }) => {
      if (method === "POST" && url === "/Generate/F") {
        unlocked = true;
        return { headers: { "Set-Cookie": "ceneo=ok" } };
      }
      if (!unlocked) return ceneoBlockPage;
      return url === "/1" ? ceneoProduct : ceneoResults;
    });
    serve("ceneo/search", { query: "Transcend SDC500S" });

    await run("ceneo", "search");
    const post = await world.backend.waitFor("POST", "ceneo/search/batch");

    expect(post.body).toEqual({
      results: [
        {
          id: "r1",
          status: "ok",
          output: { offers: [{ name: "Transcend SDXC 128GB", price: 320.5, marketplace: "allegro", url: "https://www.ceneo.pl/1" }] },
        },
      ],
    });
    const [search, unlock, again] = sites.requests;
    expect(search.url).toBe("/;szukaj-Transcend+SDC500S");
    expect(unlock.body).toMatch(/^Hash=[0-9a-f]{32}&__RequestVerificationToken=tok$/);
    expect(again.headers.cookie).toBe("ceneo=ok");
    expect(unlock.headers).toMatchObject({
      accept: "*/*",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "content-length": String(unlock.body.length),
      "user-agent": search.headers["user-agent"],
    });
    expect(world.backend.find("GET", "proxies")).toHaveLength(1);
  });

  it("serves a Skąpiec search", async () => {
    sites.respond(({ url }) => (url.startsWith("/szukaj") ? skapiecResults : skapiecProduct));
    serve("skapiec/search", { query: "karta SD 128GB" });

    await run("skapiec", "search");
    const post = await world.backend.waitFor("POST", "skapiec/search/batch");

    expect(post.body.results).toEqual([
      { id: "r1", status: "ok", output: { offers: [{ name: "Lexar 128GB", offerCount: 4, price: 125, marketplace: "empik", url: "https://www.skapiec.pl/site/cat/1/comp/1" }] } },
    ]);
    expect(sites.requests[0]).toMatchObject({ host: "www.skapiec.pl", url: "/szukaj?query=karta+SD+128GB" });
  });

  it("serves Amazon product details through a captcha", async () => {
    let solved = false;
    sites.respond(({ url }) => {
      if (url.startsWith("/gp/twister/")) return { status: 404 };
      if (url.startsWith("/errors/validateCaptcha")) {
        solved = true;
        return { status: 302, headers: { Location: "/gp/aw/d/B07CZC6XHS", "Set-Cookie": "session-id=1" } };
      }
      return solved ? amazonProduct : captchaPage;
    });
    serve("amazon/details", { asin: "B07CZC6XHS", tld: "pl" });

    await run("amazon", "details");
    const post = await world.backend.waitFor("POST", "amazon/details/batch");

    expect(post.body.results).toEqual([
      {
        id: "r1",
        status: "ok",
        output: {
          brand: "Transcend",
          model: null,
          quantity: null,
          used: false,
          color: null,
          size: null,
          weight: null,
          capacity: null,
          gtin: null,
          other: "Typ: MLC",
        },
      },
    ]);
    expect(sites.requests.map(({ url }) => url.split("?")[0])).toEqual([
      "/gp/twister/ajaxv2",
      "/gp/aw/d/B07CZC6XHS",
      "/errors/validateCaptcha",
      "/gp/aw/d/B07CZC6XHS",
    ]);
  });

  it("fails a request blocked on every proxy", async () => {
    sites.respond(() => '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>');
    serve("ceneo/search", { query: "a" });

    await run("ceneo", "search");
    const post = await world.backend.waitFor("POST", "ceneo/search/batch");

    expect(post.body.results).toEqual([{ id: "r1", status: "failed", error: "turnstile" }]);
    expect(sites.requests).toHaveLength(ON_DEMAND_MAX_ATTEMPTS);
  });

  it("posts metrics with the site and the type", async () => {
    sites.respond(({ url }) => (url.startsWith("/szukaj") ? skapiecResults : skapiecProduct));
    serve("skapiec/search", { query: "a" });

    await run("skapiec", "search");
    await world.backend.waitFor("POST", "skapiec/search/batch");
    cronJobs.filter((job) => job.cronTime === "0 * * * * *").forEach((job) => job.onTick());
    const post = await world.backend.waitFor("POST", "scrapers/it/metrics");

    expect(post.body).toMatchObject({ site: "skapiec", type: "search" });
    expect(post.body.metrics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: "on_demand", outcome: "ok", value: 1 }),
        expect.objectContaining({ metric: "responses", outcome: "data", value: 2 }),
      ])
    );
  });
});
