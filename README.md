# מולי

WhatsApp grocery assistant. The product spec is in `מולי - אפיון מוצר וטכני v2.md`.

## Run it

Needs Docker Desktop, Node 24+ and uv. Copy `.env.example` to `.env.local` and fill it in.

| Command | What it does |
| --- | --- |
| `npm install` | Installs packages |
| `npm run db` | Starts Postgres on port 5433 |
| `npm run db:schema` | Creates the tables. Safe to repeat |
| `npm run prices` | Downloads new price files. Safe to repeat |
| `npm run dev` | Starts the bot on port 3000 |
| `npm test` | Unit tests |
| `npm run e2e` | Full bot test with a stand-in for WhatsApp |

## Layout

- `apps/web`: Next.js, WhatsApp webhook and replies
- `packages/core`: reads Hebrew lists, sorts them by department. No AI
- `services/prices`: Python, official Yochananof files into Postgres
- `db/schema.sql`: all tables

Prices come from the portal linked on [gov.il](https://www.gov.il/he/pages/cpfta_prices_regulations).
It keeps about three days of files, so run `npm run prices` daily to avoid gaps in price history.
