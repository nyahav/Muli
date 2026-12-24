"""Writes parsed files to Postgres. Each file is one transaction."""

import json
from datetime import datetime
from pathlib import Path

import psycopg

from .parse import Item, Promotion, Store
from .portal import PriceFile

MAX_DROP = 0.30          # a full file with 30% fewer items is probably broken
MAX_JUMPS = 0.01         # so is one where over 1% of prices changed 5x


class SuspiciousFile(Exception):
    pass


# Rami Levy and Osher Ad rarely publish their list of branches. These come from their files and websites (12.2026).
# A branch we can't name for sure is left out, because prices of the wrong branch are worse than none.
KNOWN: dict[str, dict[str, list[str]]] = json.loads(Path(__file__).with_name("branches.json").read_text(encoding="utf-8"))


def save_stores(db: psycopg.Connection, chain: str, stores: list[Store]) -> list[str]:
    """Returns the codes of the branches that have a name."""
    known = KNOWN.get(chain, {})
    rows = [(f"{chain}-{code}", chain, code, name, address or None, city) for code, (name, city, address) in known.items()]
    rows += [(f"{chain}-{s.code}", chain, s.code, s.name, s.address, None) for s in stores if s.chain == chain and s.name and s.code not in known]
    with db.transaction(), db.cursor() as cur:
        cur.executemany(
            """insert into branches (id, chain_id, store_code, name, address, city) values (%s,%s,%s,%s,%s,%s)
               on conflict (id) do update set name = excluded.name, address = excluded.address, city = excluded.city""", rows)
    return [code for (code,) in db.execute("select store_code from branches where chain_id = %s order by store_code", (chain,))]


def used_stores(db: psycopg.Connection, chain: str) -> set[str]:
    """Branches somebody shops at."""
    return {code for (code,) in db.execute(
        "select distinct b.store_code from accounts a join branches b on b.id = a.home_branch_id where b.chain_id = %s", (chain,))}


def is_loaded(db: psycopg.Connection, name: str) -> bool:
    return db.execute("select 1 from price_files where file_name = %s", (name,)).fetchone() is not None


def _mark(cur: psycopg.Cursor, file: PriceFile, count: int) -> None:
    cur.execute("insert into price_files (file_name, item_count) values (%s, %s)", (file.name, count))


def save_items(db: psycopg.Connection, file: PriceFile, items: list[Item]) -> int:
    """Returns how many prices changed."""
    branch = f"{file.chain}-{file.store}"
    published = datetime.strptime(file.stamp, "%Y%m%d-%H%M%S")
    with db.transaction(), db.cursor() as cur:
        cur.execute("""create temp table incoming (code text, is_barcode bool, name text, manufacturer text, unit text,
                       quantity numeric, is_weighted bool, price numeric(10,2), unit_price numeric(10,2),
                       last_sale_at timestamp, updated_at timestamp) on commit drop""")
        with cur.copy("copy incoming from stdin") as copy:
            for i in items:
                copy.write_row((i.code, i.is_barcode, i.name, i.manufacturer, i.unit, i.quantity, i.is_weighted,
                                i.price, i.unit_price, i.last_sale_at, i.updated_at))
        before, jumps = cur.execute(
            """select count(*), count(*) filter (where n.price > p.price * 5 or n.price * 5 < p.price)
               from prices p join chain_items c on c.id = p.chain_item_id
               left join incoming n on n.code = c.item_code where p.branch_id = %s""", (branch,)).fetchone()
        full = file.kind == "PriceFull"
        if full and len(items) < before * (1 - MAX_DROP):
            raise SuspiciousFile(f"{file.name}: {len(items)} items, had {before}")
        if full and before and jumps > before * MAX_JUMPS:
            raise SuspiciousFile(f"{file.name}: {jumps} prices changed 5x")

        cur.execute(
            """insert into chain_items (chain_id, item_code, is_barcode, name, manufacturer, unit, quantity, is_weighted)
               select %s, code, is_barcode, name, manufacturer, unit, quantity, is_weighted from incoming
               on conflict (chain_id, item_code) do update set name = excluded.name,
                 manufacturer = excluded.manufacturer, unit = excluded.unit, quantity = excluded.quantity,
                 is_weighted = excluded.is_weighted, is_barcode = excluded.is_barcode
               where (chain_items.name, chain_items.manufacturer, chain_items.unit, chain_items.quantity, chain_items.is_weighted, chain_items.is_barcode)
                 is distinct from (excluded.name, excluded.manufacturer, excluded.unit, excluded.quantity, excluded.is_weighted, excluded.is_barcode)""",
            (file.chain,))
        cur.execute(
            """insert into price_changes (branch_id, chain_item_id, price, valid_from)
               select %(b)s, c.id, n.price, %(t)s from incoming n
               join chain_items c on c.chain_id = %(c)s and c.item_code = n.code
               left join prices p on p.branch_id = %(b)s and p.chain_item_id = c.id
               where p.price is distinct from n.price on conflict do nothing""",
            {"b": branch, "t": published, "c": file.chain})
        changed = cur.rowcount
        cur.execute(
            """insert into prices (branch_id, chain_item_id, price, unit_price, last_sale_at, updated_at)
               select %s, c.id, n.price, n.unit_price, n.last_sale_at, n.updated_at from incoming n
               join chain_items c on c.chain_id = %s and c.item_code = n.code
               on conflict (branch_id, chain_item_id) do update set price = excluded.price,
                 unit_price = excluded.unit_price, last_sale_at = excluded.last_sale_at,
                 updated_at = excluded.updated_at
               where (prices.price, prices.unit_price, prices.last_sale_at, prices.updated_at)
                 is distinct from (excluded.price, excluded.unit_price, excluded.last_sale_at, excluded.updated_at)""", (branch, file.chain))
        if full:  # items no longer sold here
            cur.execute(
                """delete from prices p using chain_items c where c.id = p.chain_item_id and p.branch_id = %s
                   and not exists (select 1 from incoming n where n.code = c.item_code)""", (branch,))
        _mark(cur, file, len(items))
    return changed


def save_promotions(db: psycopg.Connection, file: PriceFile, promos: list[Promotion]) -> None:
    branch = f"{file.chain}-{file.store}"
    with db.transaction(), db.cursor() as cur:
        if file.kind == "PromoFull":
            cur.execute("delete from promotions where branch_id = %s", (branch,))
        else:
            cur.execute("delete from promotions where branch_id = %s and promotion_id = any(%s)",
                        (branch, [p.id for p in promos]))
        cur.executemany("""insert into promotions (branch_id, promotion_id, description, starts_at, ends_at, audience, is_coupon,
                             min_purchase, redemption_limit, only_at) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                        [(branch, p.id, p.description, p.starts_at, p.ends_at, p.audience, p.is_coupon,
                          p.min_purchase, p.redemption_limit, p.only_at) for p in promos])
        cur.executemany("insert into promotion_items values (%s,%s,%s,%s,%s,%s)",
                        [(branch, p.id, *row) for p in promos for row in p.items])
        _mark(cur, file, len(promos))
