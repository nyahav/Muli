"""Updates prices for every branch we know. Run: npm run prices, or npm run prices osherad for one chain."""

import os
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import psycopg
import requests

from .load import SuspiciousFile, is_loaded, save_items, save_promotions, save_stores, used_stores
from .parse import parse_items, parse_promotions, parse_stores
from .portal import Portal, PriceFile, parse_name

# Public user names on the portal, and each chain's number. Names of chains are in db/migrations.
CHAINS = {"yohananof": "7290803800003", "RamiLevi": "7290058140886", "osherad": "7290103152017"}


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


def update_store(db: psycopg.Connection, portal: Portal, files: list[PriceFile], store: str, hourly: bool) -> int:
    """Returns how many files were loaded. One full file a day is enough for a branch nobody uses yet."""
    count = 0
    for kind in ("Price", "Promo"):
        for file in pending(files, store, kind)[: None if hourly else 1]:
            if is_loaded(db, file.name):
                continue
            xml = portal.download(file.name)
            if kind == "Price":
                save_items(db, file, parse_items(xml))
            else:
                save_promotions(db, file, parse_promotions(xml))
            count += 1
    return count


def update_chain(db: psycopg.Connection, username: str) -> bool:
    chain, failed = CHAINS[username], 0
    portal = Portal(username)
    names = portal.names()
    files = [f for n in names if (f := parse_name(n)) and f.chain == chain]
    stores_file = max((n for n in names if n.startswith("Stores")), default=None)
    stores = save_stores(db, chain, parse_stores(portal.download(stores_file)) if stores_file else [])
    used, count = used_stores(db, chain), 0
    for done, store in enumerate(sorted(stores, key=lambda s: (s not in used, s))):
        if done % 10 == 1:
            db.execute("analyze")  # a first load is a flood of rows, and until the database counts them the website is slow
        try:
            count += update_store(db, portal, files, store, store in used)
        except (SuspiciousFile, requests.RequestException, OSError, ET.ParseError) as e:  # the other branches still get theirs
            print(f"SKIPPED {username} {store}: {type(e).__name__} {e}", file=sys.stderr)
            failed += 1
    db.execute("analyze")
    print(f"{username}: {count} files for {len(stores)} branches" + (f", {failed} skipped" if failed else ""), flush=True)
    return not failed


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    ok = True
    with psycopg.connect(database_url(), autocommit=True) as db:
        for username in sys.argv[1:] or CHAINS:
            try:
                ok = update_chain(db, username) and ok
            except (requests.RequestException, RuntimeError) as e:
                print(f"SKIPPED {username}: {type(e).__name__} {e}", file=sys.stderr)
                ok = False
    print("Done")
    return int(not ok)


if __name__ == "__main__":
    sys.exit(main())
