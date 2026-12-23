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
            manufacturer=_text(el, "ManufactureName"), unit=_text(el, "UnitQty"),
            quantity=_number(el, "Quantity"), is_weighted=_text(el, "bIsWeighted") == "1",
            price=price, unit_price=_number(el, "UnitOfMeasurePrice"),
            last_sale_at=_time(el, "LastSaleDateTime"), updated_at=updated,
        )
    return list(items.values())


def parse_promotions(xml: bytes) -> list[Promotion]:
    promos = {}
    for el in ET.fromstring(xml).iter("Promotion"):
        pid = _text(el, "PromotionID")
        if not pid:
            continue
        rows = {}
        for i in el.iter("PromotionItem"):
            if code := _text(i, "ItemCode"):
                rows[code] = (code, _text(i, "RewardType"), _number(i, "MinQty"), _number(i, "DiscountedPrice"))
        promos[pid] = Promotion(
            id=pid, description=_text(el, "PromotionDescription") or "",
            starts_at=_time(el, "PromotionStartDateTime"), ends_at=_time(el, "PromotionEndDateTime"),
            audience=_text(el, "ClubID") or "", is_coupon=_text(el, "AdditionalIsCoupon") == "1",
            items=list(rows.values()),
        )
    return list(promos.values())
