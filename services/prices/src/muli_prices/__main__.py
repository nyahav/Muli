"""Updates prices for the pilot branch. Run: npm run prices"""

import os
import sys
from pathlib import Path

import psycopg

from .load import SuspiciousFile, is_loaded, save_items, save_promotions, save_stores
from .parse import parse_items, parse_promotions, parse_stores
from .portal import Portal, PriceFile, parse_name

USERNAME = "yohananof"
STORES = ["019"]  # אור יהודה גדול, המפעל 2. Add store codes here to expand.


def pending(files: list[PriceFile], store: str, kind: str) -> list[PriceFile]:
    """The newest full file, then every hourly update published after it."""
    mine = sorted((f for f in files if f.store == store), key=lambda f: f.stamp)
    full = [f for f in mine if f.kind == f"{kind}Full"][-1:]
    since = full[0].stamp if full else ""
    return full + [f for f in mine if f.kind == kind and f.stamp > since]


def database_url() -> str:
    if url := os.environ.get("DATABASE_URL"):
        return url
    env = Path(__file__).parents[4] / ".env.local"
    for line in env.read_text(encoding="utf-8").splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip()
    raise SystemExit("DATABASE_URL is missing from .env.local")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    failed = False
    portal = Portal(USERNAME)
    names = portal.names()
    files = [f for n in names if (f := parse_name(n))]
    stores_file = max(n for n in names if n.startswith("Stores"))
    with psycopg.connect(database_url(), autocommit=True) as db:
        save_stores(db, parse_stores(portal.download(stores_file)))
        for store in STORES:
            for kind in ("Price", "Promo"):
                for file in pending(files, store, kind):
                    if is_loaded(db, file.name):
                        continue
                    xml = portal.download(file.name)
                    try:
                        if kind == "Price":
                            items = parse_items(xml)
                            print(f"{file.name}: {len(items)} items, {save_items(db, file, items)} price changes")
                        else:
                            promos = parse_promotions(xml)
                            save_promotions(db, file, promos)
                            print(f"{file.name}: {len(promos)} promotions")
                    except SuspiciousFile as e:
                        print(f"SKIPPED, looks broken: {e}", file=sys.stderr)
                        failed = True
                        break
    print("Done")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
