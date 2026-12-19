# CLAUDE.md

Node.js/TypeScript (ESM) worker scraping Amazon through rotating proxies. Stateless: gets work from the backend (`API_URL`), sends results back. Processes are chosen by site (`-s`, default `amazon`) and type (`-t`, default `pdp`): `amazon` `pdp` (price and shipper per ASIN per country; sources `aod` | `twister` | `awd` from the country's `pdpSource` list, 404 falls through to the next), `amazon` `plp` (category listings on amazon.pl, sends new ASINs), and the on-demand types `amazon` `details`, `ceneo` `search`, `skapiec` `search` (requests pulled from the backend for the deal check).

## Commands

```bash
npm start -- [-s amazon|ceneo|skapiec] [-t pdp|plp|details|search]
npx tsc --noEmit
npm run test:unit | test:integration | test:e2e | test:e2e:docker | test:live
docker compose up -d --build --remove-orphans  # COMPOSE_PROFILES=allegro adds allegro-search
```

Tests: `src/a/X.ts` → `tests/unit/a/X.test.ts`, one file per source file. Builder tests use minimal HTML fragments (`tests/support/html.ts`); a selector change needs a new test case. Integration/e2e use fakes in `tests/support/fake/` (`FakeBackend`, `FakeAmazon`).

## Rules

- `src/shared` knows no shop and imports nothing from `src/sites`.
- Flags and backend config (`ScraperConfig`: `concurrency`, `rps`, `batchSize`) apply to every mode and site; site-specific behaviour goes in site code.
- `ScrapingClient.get()` is the only path to shops, except on-demand mode (`src/shared/on-demand`), which fetches through `OnDemandClient` (HTTP/2 over `ShopConnector`, datacenter proxies); `TokenBucketQueue` only for shop requests. Backend results go through `BatchSender`.
- Shop requests outside on-demand mode go over HTTP/2 only (`Http2SessionPool` → `Http2Endpoint` → `ShopConnector`). Bottleneck is open connections (NAT, conntrack): never shorten the 15 s session idle timeout; proxy sessions carry 1 stream (one request per proxy IP at a time).
- HTML parsing uses `htmlparser2` + `find`/`findAll`/`text` (`@/shared/utils/html`), no full DOM. Selectors break silently. `AmazonPriceParser` reads a separator followed by 1-2 final digits as decimal, any other as thousands.
- Flow docs: `.claude/rules/amazon/pdp.md`, `.claude/rules/amazon/plp.md`, `.claude/rules/on-demand.md`. A logic change in PDP/PLP/on-demand updates the matching rule in the same commit.
- Metrics: `.claude/rules/metrics.md`, updated with every metric change.

## Conventions

- Imports via `@/` (`src/`), in tests `@@tests/`.
- One class per file; plain functions only for small helpers. Method names do not repeat the class name.
- A class file holds only types used in it alone, not exported; a type imported elsewhere goes to `<area>.types.ts` next to it (e.g. `src/shared/http/http.types.ts`).
- Shared services are singletons (`getInstance()`); others take defaulted constructor params as parameter properties, no `readonly`.
- 2 spaces, double quotes, semicolons, `lodash` as `_`. Comments in English.
- Brace-less arrows only when the function fits on one line.
- No `else if`, no `else` after a return: early returns.
- A blank line between consecutive logical steps of a function body; a guard `if` stays with the value it checks.
- No comments explaining why; reasoning goes in the reply or commit.
- Commit messages: short, only what changed. No `Co-Authored-By` lines.
