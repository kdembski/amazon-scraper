# amazon-scraper

[![CI](https://github.com/kdembski/amazon-scraper/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kdembski/amazon-scraper/actions/workflows/ci.yml)
[![Deploy](https://github.com/kdembski/amazon-scraper/actions/workflows/deploy.yml/badge.svg)](https://github.com/kdembski/amazon-scraper/actions/workflows/deploy.yml)

<img width="1303" height="777" alt="2" src="https://github.com/user-attachments/assets/6a73cde5-d70a-4ee3-85e0-c708a0695e8b" />

Stateless worker that scrapes Amazon through rotating proxies. It gets work from the backend (`API_URL`) and sends results back.

Modes (`-t`):

- `pdp` (default): price and shipper for each ASIN in each country.
- `plp`: category listings on amazon.pl, sends new ASINs.

## Stack

- Node.js 22, TypeScript (ESM), `tsx`, built with `pkgroll`
- `axios`, `undici` (on-demand HTTP client)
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
| `PDP_COUNT`, `PLP_COUNT` | number of replicas in Docker Compose |
| `AMAZON_DETAILS_COUNT`, `CENEO_SEARCH_COUNT`, `SKAPIEC_SEARCH_COUNT` | optional: replicas of the on-demand services (default 1) |
| `PDP_HEAP_MB`, `PLP_HEAP_MB` | optional: `--max-old-space-size` per replica in MB (default 2048 / 4096) |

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
```

Type check and tests:

```bash
npx tsc --noEmit
npm run test:unit
npm run test:integration
npm run test:e2e
```
