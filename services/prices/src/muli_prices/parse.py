"""Turns the chain's XML files into plain rows."""

import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, InvalidOperation


@dataclass(frozen=True)
class Store:
    chain: str
    code: str
    name: str
    address: str | None


@dataclass(frozen=True)
class Item:
    code: str
    is_barcode: bool
    name: str
    manufacturer: str | None
    unit: str | None
    quantity: Decimal | None
    is_weighted: bool
    price: Decimal
    unit_price: Decimal | None
    last_sale_at: datetime | None
    updated_at: datetime


@dataclass(frozen=True)
class Promotion:
    id: str
    description: str
    starts_at: datetime | None
    ends_at: datetime | None
    audience: str
    is_coupon: bool
    items: list[tuple] = field(default_factory=list)  # code, reward_type, min_qty, discounted_price
    min_purchase: Decimal | None = None  # only above this basket total
    redemption_limit: int | None = None
    only_at: str | None = None           # certain days or hours


def _text(el: ET.Element, tag: str) -> str | None:
    value = " ".join((el.findtext(tag) or "").split())
    return None if value.lower() in ("", "unknown", "לא ידוע") else value


def _number(el: ET.Element, tag: str) -> Decimal | None:
    try:
        return Decimal(_text(el, tag) or "")
    except InvalidOperation:
        return None


def _time(el: ET.Element, tag: str) -> datetime | None:
    value = _text(el, tag)
    return datetime.fromisoformat(value) if value else None


# Chains that leave the package's unit out still say what the price per unit is counted in.
UNITS = {"ליטר": "ליטר", '100 מ"ל': "מיליליטר", 'ק"ג': "קילוגרם", "מטר": "מטרים"}


def parse_stores(xml: bytes) -> list[Store]:
    root = ET.fromstring(xml)
    chain = _text(root, "ChainID")
    return [Store(chain, _text(s, "StoreID"), _text(s, "StoreName") or "", _text(s, "Address"))
            for s in root.iter("Store")]


def parse_items(xml: bytes) -> list[Item]:
    items = {}
    for el in ET.fromstring(xml).iter("Item"):
        code, name, price = _text(el, "ItemCode"), _text(el, "ItemName"), _number(el, "ItemPrice")
        updated = _time(el, "PriceUpdateTime")
        if not (code and name and updated and price and price > 0):
            continue
        items[code] = Item(
            code=code, is_barcode=_text(el, "ItemType") == "1", name=name,
            manufacturer=_text(el, "ManufactureName"), unit=_text(el, "UnitQty") or UNITS.get(_text(el, "UnitOfMeasure") or ""),
            quantity=_number(el, "Quantity"), is_weighted=_text(el, "bIsWeighted") == "1",
            price=price, unit_price=_number(el, "UnitOfMeasurePrice"),
            last_sale_at=_time(el, "LastSaleDateTime"), updated_at=updated,
        )
    return list(items.values())


def _group(el: ET.Element) -> dict[str, tuple]:
    return {code: (code, _text(i, "RewardType"), _number(i, "MinQty"), _number(i, "DiscountedPrice"))
            for i in el.iter("PromotionItem") if (code := _text(i, "ItemCode")) and code.strip("0")}


def _rows(promotion: ET.Element) -> list[tuple]:
    groups = [g for g in (_group(el) for el in promotion.iter("Group")) if g] or [_group(promotion)]
    if len(groups) == 1:
        return list(groups[0].values())
    # "Buy these, get those." Only the plain case is clear: more of the same item for free.
    rows = []
    for code, (_, _, paid, price) in groups[0].items():
        gift = groups[1].get(code)
        if len(groups) == 2 and paid and price and gift and gift[1] == "1" and gift[2] and gift[3] == 0:
            rows.append((code, "1", paid + gift[2], paid * price))
    return rows


def _only_at(promotion: ET.Element) -> list[str]:
    """Days or hours when it applies. Some chains only repeat the hour of the first and last day, which says nothing."""
    times = [t] if (t := _text(promotion, "PromotionDays")) else []
    for side in ("Start", "End"):
        hour = _text(promotion, f"Promotion{side}Hour")
        if hour and not (_text(promotion, f"Promotion{side}DateTime") or "").endswith(hour):
            times.append(hour)
    return times


def parse_promotions(xml: bytes) -> list[Promotion]:
    promos = {}
    for el in ET.fromstring(xml).iter("Promotion"):
        pid = _text(el, "PromotionID")
        if not pid:
            continue
        minimum = max((n for g in el.iter("Group") if (n := _number(g, "MinPurchaseAmount"))), default=None)
        times = _only_at(el)
        promos[pid] = Promotion(
            id=pid, description=_text(el, "PromotionDescription") or "",
            starts_at=_time(el, "PromotionStartDateTime"), ends_at=_time(el, "PromotionEndDateTime"),
            audience=_text(el, "ClubID") or "", is_coupon=_text(el, "AdditionalIsCoupon") == "1",
            items=_rows(el), min_purchase=minimum, only_at=" ".join(times) or None,
            redemption_limit=int(_number(el, "RedemptionLimit") or 0) or None,
        )
    return list(promos.values())
