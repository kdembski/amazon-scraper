# amazon-scraper

[![CI](https://github.com/kdembski/amazon-scraper/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kdembski/amazon-scraper/actions/workflows/ci.yml)
[![Deploy](https://github.com/kdembski/amazon-scraper/actions/workflows/deploy.yml/badge.svg)](https://github.com/kdembski/amazon-scraper/actions/workflows/deploy.yml)

<img width="1303" height="777" alt="2" src="https://github.com/user-attachments/assets/6a73cde5-d70a-4ee3-85e0-c708a0695e8b" />

Stateless worker that scrapes Amazon, Ceneo, Skąpiec and Allegro, through rotating proxies or directly. It gets work from the backend (`API_URL`) and sends results back.

Modes (`-t`), each for the sites (`-s`, default `amazon`) in brackets:

- `pdp` (default; `amazon`): price and shipper for each ASIN in each country.
- `plp` (`amazon`): category listings on amazon.pl, sends new ASINs.
- `details` (`amazon`): on-demand product details of one ASIN.
- `search` (`ceneo`, `skapiec`, `allegro`): on-demand search, sends the offers of the products found.

## Stack

- Node.js 22, TypeScript (ESM), `tsx`, built with `pkgroll`
- `axios`
- `htmlparser2` + `css-select` for HTML parsing
- `cron`, `lodash`
- `vitest` (unit, integration, e2e, live tests)
- Docker / Docker Compose

## Running

Copy `.env.example` to `.env` and fill it in:

| Variable | Description |
|---|---|
| `API_URL`, `API_TOKEN` | backend URL and token |
| `PROXY_API_KEY`, `PROXY_API_KEY2` | Webshare API keys |
| `PROXY_LIST_URL` | optional: own proxy list instead of Webshare |
| `NAME`, `NAME_PREFIX` | scraper name (local runs; Docker Compose sets it per service) |
| `AMAZON_PDP_COUNT`, `AMAZON_PLP_COUNT`, `AMAZON_DETAILS_COUNT`, `CENEO_SEARCH_COUNT`, `SKAPIEC_SEARCH_COUNT`, `ALLEGRO_SEARCH_COUNT` | replicas per Docker Compose service (default 0; `ALLEGRO_SEARCH_COUNT` at most 1 per egress IP, and the deploy builds and starts `allegro-search` only where it is at least 1) |
| `ALLEGRO_FIREFOX_VERSION` | Firefox version in the Allegro browser's User-Agent, keep it at the current release (default `162.0`) |
| `ALLEGRO_PROFILE_DIR` | optional: directory holding the browser profile in `profile/` (default `/data/allegro-profile`, a volume in `docker-compose.yml`) |
| `AMAZON_PDP_HEAP_MB`, `AMAZON_PLP_HEAP_MB` | optional: `--max-old-space-size` per replica in MB (default 2048 / 4096) |

Locally:

```bash
npm install
npm start            # pdp
npm start -- -t plp  # plp
npm start -- -s ceneo -t search  # on-demand Ceneo search
```

Docker:

```bash
docker compose up -d --build --remove-orphans
COMPOSE_PROFILES=allegro docker compose up -d --build --remove-orphans  # with allegro-search
```

Type check and tests:

```bash
npx tsc --noEmit
npm run test:unit
npm run test:integration
npm run test:e2e
```
