---
paths:
  - "src/shared/on-demand/**"
  - "src/shared/http/proxy/OnDemandHttp2Endpoint.ts"
  - "src/shared/interfaces/OnDemandRunner.ts"
  - "src/shared/interfaces/SearchPageScraper.ts"
  - "src/sites/ComparisonSearchPageScraper.ts"
  - "src/sites/ceneo/**"
  - "src/sites/skapiec/**"
  - "src/sites/allegro/**"
  - "src/sites/amazon/details/**"
  - "src/sites.ts"
  - "tests/unit/shared/on-demand/**"
  - "tests/integration/on-demand.test.ts"
---

# On-demand – flow

Goal: fetch pages the backend's deal check asks for (Amazon product details, Ceneo, Skąpiec and Allegro offers) from the scrapers' proxies or browser instead of the backend's own IP.

**A logic change in on-demand code updates this file in the same commit.**

## Processes

| Site | Type | Scraper | Endpoints `<site>/<type>` (`GET …/scrap?batchSize=n`, `POST …/batch`) | Runner (`OnDemandRunner`) |
|---|---|---|---|---|
| `amazon` | `details` | `AmazonDetailsScraper` | `amazon/details` | `AmazonDetailsPageScraper` |
| `ceneo` | `search` | `CeneoSearchScraper` | `ceneo/search` | `SearchRunner` + `CeneoSearchPageScraper` |
| `skapiec` | `search` | `SkapiecSearchScraper` | `skapiec/search` | `SearchRunner` + `SkapiecSearchPageScraper` |
| `allegro` | `search` | `AllegroSearchScraper` | `allegro/search` | `SearchRunner` + `AllegroSearchPageScraper` |

Layers as in PDP: `OnDemandScraper` (≈ `AmazonPdpScraper`) → `OnDemandRequestScraper` (≈ `AmazonPdpAdScraper`) → runner / page scraper (≈ `AmazonPdpCountryScraper`) → `OnDemandClient` (≈ `ScrapingClient`) → `OnDemandHttp2Endpoint` (≈ `Http2Endpoint`) → `ShopConnector`; results via `OnDemandResultSender` (≈ `AmazonPdpResultSender`).

Request: `{ id, input, timeoutMs }` (`timeoutMs`: time left until the backend's 30 s timeout, counted from queueing, at handout). Inputs: `details` `{ asin, tld }`, `search` `{ query }`.
Result: `{ id, status: "ok", output }` or `{ id, status: "failed", error }`. Outputs: `details` `{ brand, model, quantity, used, color, size, weight, capacity, gtin, other }` (see Amazon details), `search` `{ offers: [{ name, price, marketplace, url, image?, additionalImages?, rating?, recentlyBought?, offerCount?, parameters? }] }`. Optional fields only when the search page has them (positive numbers, non-empty lists): `additionalImages` (Allegro: up to 2 photos after the main one, `s360`), `rating` `{ average, count }` (all three), `recentlyBought` (Allegro: buyers of the product in 30 days; Ceneo: pieces bought in 90 days), `offerCount` (Allegro: offers of the product; Ceneo: shops; Skąpiec: offers), `parameters` `[{ name, values }]` (Allegro, Ceneo).
`error`: `blocked`, `turnstile`, `captcha`, `timeout`, `network`, `http_<status>`, `parse_error`.

## Flow

1. Start: `OnDemandProxyPool.load()` (Webshare datacenter plans via `ProxyList`, picked by weight in `ProxyPlans`, shared with `ProxyService`), hourly reload.
2. `OnDemandScraper.scrape()` every 1 s: free slots = `ScraperConfig.batchSize` − `OnDemandRequestScraper.inFlight`; none → skip. Else `GET <path>/scrap?batchSize=<free>`; a failed batch load is logged.
3. `OnDemandRequestScraper.execute(request)` per request, without awaiting: up to 6 attempts (`runner.maxAttempts` when set), each `runner.execute(input, new OnDemandClient(pool.pick()))` on another proxy; `parse_error` is not retried. The whole request has `timeoutMs` − 1 s (`ON_DEMAND_SEND_MARGIN_MS`, for `BatchSender` and the POST) (`timeout`), no limit without `timeoutMs`; the running attempt is not cancelled, but no further attempt starts.
4. Result → `OnDemandResultSender.ok()` / `failed()` → `BatchSender("<path>/batch", maxSize 100, flush 200 ms)`.

`batchSize` = most requests in flight; `concurrency` and `rps` limit the page fetches of `OnDemandClient` (`TokenBucketQueue`, see below).

## `OnDemandClient`

One proxy IP (none for a runner with `direct`, `OnDemandProxyPool.getUrl(direct)`), one fingerprint and one cookie jar per attempt. Transport: `OnDemandHttp2Endpoint.request(host, path, …)`, HTTP/2 over `ShopConnector` (fingerprint TLS and SETTINGS, h2 only, certificates not verified), one session per host closed after 15 s idle, its socket tracked by `ProxyService.track` (`connections`, `bytes_in`, `bytes_out`); GET and POST; gzip/deflate/br/zstd decoded. Headers: the same `FingerprintGenerator` fingerprint as the TLS (Chrome on Windows) + `accept-language: pl-PL,pl;q=0.9`. Same-host redirects followed by hand (max 5, cookies of every hop kept). Statuses ≥ 400 are returned, not thrown. 20 s per HTTP request. Every `get` / `post` (redirect hops and body read included) takes one `TokenBucketQueue` slot; a fetch queued past the deadline still runs.

## Sites

- **Search** (`SearchRunner`): two steps, no filtering (the backend's model filters the offers). 1. `search`: the query, every product of the first results page; none → `[]`; blocked → the request fails. 2. `getOffer`: a product that carries its `offer` from the search page (Allegro) keeps it; otherwise the product page of every product, in parallel on the same client, 5 s each. Its shop offers (`ComparisonSearchPageScraper.getOffer`, `ShopOfferParser` with per-site selectors) → `pickOffer`: the cheapest Allegro offer, else the cheapest of the other shops, never Amazon; only Amazon → product dropped. `price` and `marketplace` are of that offer; `url` is the comparison site's product page, never its redirect to the shop. A product page that fails (error, timeout, no shop offers = `blocked`) drops its product: its shop might be Amazon. No offer left and any product page failed → the request fails with that error.
  - `marketplace` (`toMarketplace`): `allegro`, `avans`, `electro`, `empik`, `erli`, `euro`, `kaufland`, `komputronik`, `mediaexpert`, `mediamarkt`, `morele`, `neonet`, `oleole`, `xkom`, any other shop `other`
- **Ceneo** (`CeneoSearchPageScraper`): `https://www.ceneo.pl/;szukaj-<words joined by +>`. Results page = `cat-prod-row` or `class="not-found`; anything else is a block page. Block page with `__RequestVerificationToken` → POST `/Generate/F` (`Hash` = 16 random bytes hex) with XHR headers, fetch again; still blocked → `blocked`. No token (Cloudflare Turnstile) → `turnstile`. Products: rows with a name, `data-productid` and `data-productminprice` > 0, without names starting `Oferta specjalna`; `image` = `src` of `.cat-prod-row__foto img`, made absolute; `rating` = `.product-score` and the number in `.prod-review__qo`; `recentlyBought` = `data-productrecentlypurchased`; `offerCount` = the number in `.shop-numb`; `parameters` = `.prod-params li` split at the first `:`, one value each. Product page `https://www.ceneo.pl/<data-productid>`: `.product-offers__list__item`, at most 15 of the product's offers; no unlocking.
- **Skąpiec** (`SkapiecSearchPageScraper`, `SearchRunner` with `direct`: without a proxy, `NO_DIRECT` keeps the proxy): `https://www.skapiec.pl/szukaj?query=<words joined by +>`. Results page = a JSON-LD `ItemList` with numeric `numberOfItems` (0 without results); otherwise `blocked`. Products: JSON-LD `Product` with `url`, `offers.priceCurrency` `PLN` and numeric `lowPrice`; `image` = its string `image` over https; `rating` = `aggregateRating.ratingValue` / `ratingCount`; `offerCount` = `offers.offerCount`. Product page = that `url`: `.product-offer`. No unlocking.
- **Amazon details** (`AmazonDetailsPageScraper`, `direct`: every client without a proxy, over the server's IPv4; proxy IPs get the page without its details; `NO_DIRECT` keeps the proxy), in one client: first twister `https://www.amazon.<tld>/gp/twister/ajaxv2?asinList=<asin>&id=<asin>&parentAsin=<asin>&mType=full&…` (referer the product page). Only products with variants have it; the others answer 404. Twister page (`AmazonDetailsParser.getTwisterPage`, JSON parts separated by `&&&`, the HTML of each feature in `Value.content` wrapped in a `div` with the feature's id, all read as one page). With facts → `ok`; 404 or no facts → product page; another status ≥ 400 → `http_<status>`. Product page: `https://www.amazon.<tld>/gp/aw/d/<asin>` (fewer captchas than `/dp/`), fetched up to 6 times (`MAX_PAGE_FETCHES`) until it carries facts (Amazon sometimes serves the page without them); otherwise the page with the longest byline and texts. 404 → `ok` with empty attributes. Captcha (`AmazonCaptchaDetector`): a `validateCaptcha` form → GET its action with its inputs, fetch again; captcha again or error → `captcha`. Akamai `bm-verify` interstitial → `captcha` without unlocking. Not a product page (`productTitle` / `title`) → `blocked`.
  - **Page** (`AmazonDetailsParser`): facts `{ name, value }` from the sections in this order: `#productOverview_feature_div` (with `#poExpander`), `#productFactsDesktopExpander`, `#voyagerNorthstarATFData_feature_div`, `#prodDetails`, `#detailBullets_feature_div`, `#attribute_item_details_content`, `#attribute_features_and_specs_content`, `#attribute_measurements_content`, `#attribute_style_content`. A section gives its table rows with two cells (`th`/`td` or `td`/`td`) and its `.product-facts-detail` rows (`.a-col-left` / `.a-col-right`), else its top-level `li` items `name : value`. Empty values, `ASIN`, `Oceny klientów` and the bestseller rank dropped, a fact repeated in nested or several sections once. Texts: the top-level `li` of `#feature-bullets`, the text of `#productDescription`. Byline: `#bylineInfo` only as `Marka: X` or `Odwiedź sklep X` (books name authors there). Used: `#usedOnlyBuybox` (the only offer is used), or the open row (`.a-accordion-active`) of `#buyBoxAccordion` is `used…`; Renewed listings show as new and stay `false`.
  - **Output** (`AmazonDetailsBuilder`): each attribute from the first of its fact names, in this order, that has a value (the page's section order only among facts of one name). `brand`: `Marka`, `Nazwa marki`, then the byline. `model`: `Nazwa modelu`, `Numer modelu`, `Numer modelu produktu`, `Numer części`, `Model`. `quantity` (number): `Liczba sztuk`, `Liczba elementów`, `Liczba jednostek`, `Liczba produktów`, only a whole piece count (`36`, `1.0 sztuk`, `40 Sztuki`; not `750 Mililitry`). `color`: `Kolor`. `size`: `Rozmiar`. `weight`: `Masa elementu`, `Waga produktu`, `Waga przedmiotu`. `capacity`: `Pojemność`, `Pojemność pamięci`, `Pojemność pamięci masowej`, `Pojemność użytkowa`, `Objętość produktu`, `Objętość elementu`. `gtin`: `Globalny Numer Jednostki Handlowej`, `EAN`, `UPC`. Not found → `null`. Nothing from the title. `other`: the remaining facts as `name: value` (a fact of an attribute's names with the value taken is left out), then the texts, joined by `; `, max 4000 chars (`MAX_OTHER_LENGTH`).

- **Allegro** (`AllegroSearchPageScraper`, `SearchRunner` with `direct` and `maxAttempts` 1; own image `Dockerfile.browser`): pages through `AllegroBrowser`, never `OnDemandClient`. `AllegroBrowser` (singleton): one Camoucat persistent context (`camoucat` launcher, optional dependency imported lazily; `Dockerfile.browser` installs the browser it pins with `npx camoucat fetch`) with `os: "linux"`, `headless: "virtual"`, `geoip`, `locale: "pl-PL"`, config `navigator.userAgent` / `headers.User-Agent` = Linux Firefox `ALLEGRO_FIREFOX_VERSION` (default `162.0`; DataDome gives an outdated version the slider) and `headers.Accept-Language` `pl,en-US;q=0.9,en;q=0.8`; profile in `profile/` under `ALLEGRO_PROFILE_DIR` (default `/data/allegro-profile`, a volume; one replica only); the host's IP must be residential Polish (datacenter IPs are blocked). Pages one at a time in one tab; a new context first opens `https://allegro.pl/`. After each `goto` (30 s, referer the home page) the DataDome device check (`captcha-delivery.com` without slider) is awaited up to 15 s (a `content()` error while it redirects keeps waiting; after the redirect `domcontentloaded` is awaited again), then `blocked`. Slider (`title="DataDome CAPTCHA"` or `'rt':'c'`) → context closed, profile removed, `captcha` (never solved); the next request launches a fresh profile. A closed context or failed launch is relaunched by the next request; any other page error closes the context (profile kept) before it is rethrown. Search page `https://allegro.pl/listing?string=<words joined by +>&stan=nowe` (new items only); listing = a page with `script[type="application/json"][data-serialize-box-id]`, otherwise `blocked`. Products: every JSON node with string `offerId`, `title.text` and `price.mainPrice` in `PLN` with an amount > 0, not `isSponsored: true` (promoted kept), one per `offerId`; `url` and the offer's `url` = `https://allegro.pl/oferta/<offerId>` (never the listing's paid `events/clicks` link), `marketplace` `allegro`, `image` = its string `mainThumbnail` in size `s360`; `additionalImages` = `photos[1..2].medium` in size `s360` (`photos[0]` is the main thumbnail); `rating` = `productReview.rating`; `recentlyBought` = the leading number of `productPopularity.label`; `offerCount` = `productOffersCount`; `parameters` = `parameters` (`name`, `values`). No product pages.

## Debugging

- Many `turnstile` / `blocked`: the proxy IPs are flagged; check `unlocks` and `requests` `http_403`.
- `details` with `brand` / `model` null on most products: section ids or fact names changed → `AmazonDetailsParser` / `AmazonDetailsBuilder` + test; `npm run test:live` (`tests/live/amazon-details.test.ts`).
- 0 offers on Ceneo with results visible in a browser: selectors in `CeneoSearchParser` (break silently) + test.
- Many `blocked` with working searches: the shop offer selectors in `CeneoSearchPageScraper` / `SkapiecSearchPageScraper` changed.
