# CLAUDE.md

Node.js/TypeScript (ESM) worker scraping shops through rotating proxies. Stateless: gets work from the backend (`API_URL`), sends results back. Each process runs one scraper, chosen by site (`-s`) and type (`-t`): continuous (Amazon prices and listings) or on-demand (single requests pulled from the backend).

## Commands

```bash
npm start -- [-s amazon|ceneo|skapiec|allegro] [-t pdp|plp|details|search]
npx tsc --noEmit
npm run test:unit | test:integration | test:e2e | test:e2e:docker | test:live
docker compose up -d --build --remove-orphans  # COMPOSE_PROFILES=allegro adds allegro-search
```

Tests: builder tests use minimal HTML fragments (`tests/support/html.ts`); a selector change needs a new test case. Integration/e2e use fakes in `tests/support/fake/` (`FakeBackend`, `FakeAmazon`).

## Rules

- `src/shared` knows no shop.
- Flags and backend config (`ScraperConfig`: `concurrency`, `rps`, `batchSize`) apply to every mode and site; site-specific behaviour goes in site code.
- `ScrapingClient.get()` is the only path to shops, except on-demand mode (`src/shared/on-demand`), which fetches through `OnDemandClient` (an `Http2Endpoint` of its own per attempt, datacenter proxies or direct); `TokenBucketQueue` only for shop requests. Backend results go through `BatchSender`; what must finish before the process exits on SIGTERM registers in `Shutdown`.
- Shop requests outside on-demand mode go over HTTP/2 only (`Http2SessionPool` → `Http2Endpoint` → `ShopConnector`). Bottleneck is open connections (NAT, conntrack): never shorten the 15 s session idle timeout; proxy sessions carry 1 stream (one request per proxy IP at a time).
- HTML parsing uses `htmlparser2` + `find`/`findAll`/`text` (`@/sites/shared/helpers/html`), no full DOM. Selectors break silently. `AmazonPriceParser` reads a separator followed by 1-2 final digits as decimal, any other as thousands.
- When a change alters how a server is set up (host packages, Tailscale, per-server `.env` values, compose start command, `deploy.yml`), update `.claude/skills/server-setup/SKILL.md` in the same change.
