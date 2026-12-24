# מלי

WhatsApp grocery assistant. The product spec is in `מלי - אפיון מוצר וטכני v2.md`.

## Run it

Needs Docker Desktop, Node 24+ and uv. Copy `.env.example` to `.env.local` and fill it in.

| Command | What it does |
| --- | --- |
| `npm install` | Installs packages |
| `npm run db` | Starts Postgres on port 5433 |
| `npm run db:migrate` | Creates and updates the tables. Safe to repeat |
| `npm run prices` | Downloads new price files. Safe to repeat |
| `npm run dev` | Starts the bot on port 3000 |
| `npm test` | Unit tests |
| `npm run e2e` | Full bot test with a stand-in for WhatsApp |
| `npm run check:recipes` | Prices Muli's own dishes, with what goes on the list |
| `npm run check:deals` | Lists today's deals by department |
| `npm run wa:picture` | Sets the bot's WhatsApp profile picture to the logo |
| `npm run check:products` | Lists the product Muli picks for every everyday item |

## Layout

- `apps/web`: Next.js, WhatsApp webhook and replies
- `packages/core`: reads Hebrew lists, sorts them by department. No AI
- `services/prices`: Python, official Yochananof files into Postgres
- `db/migrations`: numbered database changes

Prices come from the portal linked on [gov.il](https://www.gov.il/he/pages/cpfta_prices_regulations).
It keeps about three days of files, so gaps longer than that lose price history.

On the main computer, the Windows task "Muli daily prices" runs `scripts/daily-prices.ps1` at 07:00, or as soon
as possible after that. Its log is `data/prices.log`. The task needs a Python that Windows can see outside other
apps, so the one in `.python/` was installed with `UV_PYTHON_INSTALL_DIR` set to that folder.
