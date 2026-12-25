# מלי

WhatsApp grocery assistant. The product spec is in `מלי - אפיון מוצר וטכני v2.md`.

## Run it

Needs Docker Desktop, Node 24+ and uv. Copy `.env.example` to `.env.local` and fill it in.

| Command | What it does |
| --- | --- |
| `npm install` | Installs packages |
| `npm run db` | Starts Postgres on port 5433 |
| `npm run db:migrate` | Creates and updates the tables. Safe to repeat |
| `npm run prices` | Downloads new price files of every chain. Safe to repeat. One chain: `npm run prices osherad`. The first time takes about 15 minutes |
| `npm run dev` | Starts the bot on port 3000 |
| `npm test` | Unit tests |
| `npm run e2e recipes` | Bot test of one topic, after a short core test. Topics: menu, prices, recipes, week, suppliers, deals, lists, members, signup, settings, site, agent |
| `npm run e2e` | Every topic. Run it before a deploy |
| `npm run check:recipes` | Prices Muli's own dishes, with what goes on the list |
| `npm run check:deals` | Lists today's deals by department |
| `npm run wa:picture` | Sets the bot's WhatsApp profile picture to the logo |
| `npm run check:products` | Lists the product Muli picks for every everyday item. Another branch: add its id |
| `npm run site` | Builds the public website into `apps/site/out`. Its address, WhatsApp number and email are in `apps/site/site.ts` |
| `npm run site:look` | Shows the built website on port 3100 |
| `npm run server` | Moves Muli to a server and looks after it. See `infra/README.md` |

## Layout

- `apps/web`: Next.js, WhatsApp webhook and replies
- `apps/site`: the public website. Plain files, no server. Every push that changes it publishes it to
  https://nyahav.github.io/Muli/ (`.github/workflows/site.yml`)
- `packages/core`: reads Hebrew lists, sorts them by department. No AI
- `services/prices`: Python, official files of Yochananof, Rami Levy and Osher Ad into Postgres
- `db/migrations`: numbered database changes
- `infra`: the server: containers, https, backups

Prices come from the portal linked on [gov.il](https://www.gov.il/he/pages/cpfta_prices_regulations).
It keeps about three days of files, so gaps longer than that lose price history.

Muli lives on a server, which downloads prices by itself every morning. See `infra/README.md`.

On the main computer, the Windows task "Muli daily backup" runs `scripts/daily-backup.ps1` at 09:00, or as soon as
possible after that. It brings a backup to `data/server-backups` and writes to `data/backup.log`.
The older task "Muli daily prices" (`scripts/daily-prices.ps1`) is off. Turn it on only if Muli runs on this computer again.
