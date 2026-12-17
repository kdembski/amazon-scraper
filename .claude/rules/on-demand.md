---
paths:
  - "src/shared/on-demand/**"
  - "src/shared/http/proxy/OnDemandHttp2Endpoint.ts"
  - "src/shared/interfaces/OnDemandRunner.ts"
  - "src/shared/interfaces/SearchPageScraper.ts"
  - "src/sites/ceneo/**"
  - "src/sites/skapiec/**"
  - "src/sites/amazon/details/**"
  - "src/sites.ts"
  - "tests/unit/shared/on-demand/**"
  - "tests/integration/on-demand.test.ts"
---

# On-demand – flow

Goal: fetch pages the backend's deal check asks for (Amazon product details, Ceneo and Skąpiec offers) from the scrapers' proxies instead of the backend's own IP.

**A logic change in on-demand code updates this file in the same commit.**

## Processes

| Site | Type | Scraper | Endpoints `<site>/<type>` (`GET …/scrap?batchSize=n`, `POST …/batch`) | Runner (`OnDemandRunner`) |
|---|---|---|---|---|
| `amazon` | `details` | `AmazonDetailsScraper` | `amazon/details` | `AmazonDetailsPageScraper` |
| `ceneo` | `search` | `CeneoSearchScraper` | `ceneo/search` | `SearchRunner` + `CeneoSearchPageScraper` |
| `skapiec` | `search` | `SkapiecSearchScraper` | `skapiec/search` | `SearchRunner` + `SkapiecSearchPageScraper` |

Layers as in PDP: `OnDemandScraper` (≈ `AmazonPdpScraper`) → `OnDemandRequestScraper` (≈ `AmazonPdpAdScraper`) → runner / page scraper (≈ `AmazonPdpCountryScraper`) → `OnDemandClient` (≈ `ScrapingClient`) → `OnDemandHttp2Endpoint` (≈ `Http2Endpoint`) → `ShopConnector`; results via `OnDemandResultSender` (≈ `AmazonPdpResultSender`).

Request: `{ id, input, timeoutMs }` (`timeoutMs`: time left until the backend's 30 s timeout, counted from queueing, at handout). Inputs: `details` `{ asin, tld }`, `search` `{ searches: [{ query, requiredWords: string[] }] }`.
Result: `{ id, status: "ok", output }` or `{ id, status: "failed", error }`. Outputs: `details` `{ details }`, `search` `{ offers: [{ name, price, offers? }] }`.
`error`: `blocked`, `turnstile`, `captcha`, `timeout`, `network`, `http_<status>`, `parse_error`.

## Flow

1. Start: `OnDemandProxyPool.load()` (Webshare datacenter plans via `ProxyList`, weighted like `ProxyService`), hourly reload.
2. `OnDemandScraper.scrape()` every 1 s: free slots = `ScraperConfig.batchSize` − `OnDemandRequestScraper.inFlight`; none → skip. Else `GET <path>/scrap?batchSize=<free>`; a failed batch load is logged.
3. `OnDemandRequestScraper.execute(request)` per request, without awaiting: up to 3 attempts, each `runner.execute(input, new OnDemandClient(pool.pick()))` on another proxy; `parse_error` is not retried. The whole request has `timeoutMs` − 1 s (`ON_DEMAND_SEND_MARGIN_MS`, for `BatchSender` and the POST) (`timeout`), no limit without `timeoutMs`; the running attempt is not cancelled, but no further attempt starts.
4. Result → `OnDemandResultSender.ok()` / `failed()` → `BatchSender("<path>/batch", maxSize 100, flush 200 ms)`.

`batchSize` = most requests in flight; `concurrency` and `rps` limit the page fetches of `OnDemandClient` (`TokenBucketQueue`, see below).

## `OnDemandClient`

One proxy IP (none for a runner with `direct`, `OnDemandProxyPool.getUrl(direct)`), one fingerprint and one cookie jar per attempt. Transport: `OnDemandHttp2Endpoint.request(host, path, …)`, HTTP/2 over `ShopConnector` (fingerprint TLS and SETTINGS, h2 only, certificates not verified), one session per host closed after 15 s idle, its socket tracked by `ProxyService.track` (`connections`, `bytes_in`, `bytes_out`); GET and POST; gzip/deflate/br/zstd decoded. Headers: the same `FingerprintGenerator` fingerprint as the TLS (Chrome on Windows) + `accept-language: pl-PL,pl;q=0.9`. Same-host redirects followed by hand (max 5, cookies of every hop kept). Statuses ≥ 400 are returned, not thrown. 20 s per HTTP request. Every `get` / `post` (redirect hops and body read included) takes one `TokenBucketQueue` slot; a fetch queued past the deadline still runs.

## Sites

- **Search** (`SearchRunner`): every query in order, offers whose names lack any of that query's `requiredWords` (case and diacritics ignored, substring) dropped, the rest merged (max 10 per query, a name repeated case-insensitively keeps its first offer); all empty → `[]`. A blocked query before any offer fails the whole request, even after an empty one: an empty `ok` would make the deal check price from the model's estimate alone. A blocked query after offers ends the search with those offers.
- **Ceneo** (`CeneoSearchPageScraper`): `https://www.ceneo.pl/;szukaj-<words joined by +>`. Results page = `cat-prod-row` or `class="not-found`; anything else is a block page. Block page with `__RequestVerificationToken` → POST `/Generate/F` (`Hash` = 16 random bytes hex) with XHR headers, fetch again; still blocked → `blocked`. No token (Cloudflare Turnstile) → `turnstile`. Offers: rows with a name and `data-productminprice` > 0, without names starting `Oferta specjalna`.
- **Skąpiec** (`SkapiecSearchPageScraper`, `SearchRunner` with `direct`: without a proxy, `NO_DIRECT` keeps the proxy): `https://www.skapiec.pl/szukaj?query=<words joined by +>`. Results page = a JSON-LD `ItemList` with numeric `numberOfItems` (0 without results); otherwise `blocked`. Offers: JSON-LD `Product` with `offers.priceCurrency` `PLN` and numeric `lowPrice`. No unlocking.
- **Amazon details** (`AmazonDetailsPageScraper`, `direct`: every client without a proxy, over the server's IPv4; proxy IPs get the page without its details; `NO_DIRECT` keeps the proxy), in one client: first twister `https://www.amazon.<tld>/gp/twister/ajaxv2?asinList=<asin>&id=<asin>&parentAsin=<asin>&mType=full&…` (referer the product page). Only products with variants have it; the others answer 404. Twister details (`AmazonDetailsParser.getTwisterDetails`, JSON parts separated by `&&&`, HTML in `Value.content`): `Przegląd` from `productFactsDesktop_feature_div` `#productFactsDesktopExpander`, `Specyfikacja` from the "Specyfikacja produktu" side sheet (`voyagerNorthstarATFData_feature_div`, `th.prodDetSectionEntry` + next `td`, deduplicated, joined by `; `), `Szczegóły` from `detailBullets_feature_div`. Non-empty → `ok`; 404 or empty → product page; another status ≥ 400 → `http_<status>`. Product page: `https://www.amazon.<tld>/gp/aw/d/<asin>` (fewer captchas than `/dp/`), fetched up to 6 times (`MAX_PAGE_FETCHES`) until the details carry facts (a line other than `Tytuł` / `Marka` / `Cechy`; Amazon sometimes serves the page without them); otherwise the longest details. 404 → `ok` with `details: ""`. Captcha (`AmazonCaptchaDetector`): a `validateCaptcha` form → GET its action with its inputs, fetch again; captcha again or error → `captcha`. Akamai `bm-verify` interstitial → `captcha` without unlocking. Not a product page (`productTitle` / `title`) → `blocked`. Details: `AmazonDetailsParser`, the sections of the backend's former `AmazonProductPageParser`, labelled lines, max 4000 chars. Fact sections (all but `Tytuł`, `Marka`, `Opis`) keep only table rows with two cells as `name: value`, else the top-level `li` items (`name : value` → `name: value`), joined by `; `, deduplicated, without `ASIN`, `Oceny klientów` and the bestseller rank; no rows or items → the section's text. This drops the headings, expander links, return policy and price feedback form. `Marka` without the `Marka:` prefix of `#bylineInfo`.

## Debugging

- Many `turnstile` / `blocked`: the proxy IPs are flagged; check `unlocks` and `requests` `http_403`.
- `details` without `Cechy:` / `Szczegóły:`: section ids changed → `AmazonDetailsParser` + test.
- 0 offers on Ceneo with results visible in a browser: selectors in `CeneoSearchParser` (break silently) + test.
