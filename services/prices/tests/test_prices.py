from decimal import Decimal

from muli_prices.__main__ import pending
from muli_prices.load import KNOWN
from muli_prices.parse import parse_items, parse_promotions
from muli_prices.portal import parse_name

ITEM = """<Root><Items><Item><PriceUpdateTime>2026-12-23T07:00:00</PriceUpdateTime><ItemCode>729</ItemCode>
<LastSaleDateTime>2026-12-22T21:28:43</LastSaleDateTime><ItemType>1</ItemType><ItemName>חלב  3%</ItemName>
<ManufactureName>לא ידוע</ManufactureName><UnitQty>ליטר</UnitQty><Quantity>1.00</Quantity><bIsWeighted>0</bIsWeighted>
<ItemPrice>{}</ItemPrice><UnitOfMeasurePrice>7.35</UnitOfMeasurePrice></Item></Items></Root>"""


def test_item():
    [item] = parse_items(ITEM.format("7.35").encode())
    assert (item.name, item.price, item.is_barcode, item.manufacturer) == ("חלב 3%", Decimal("7.35"), True, None)


def test_item_without_a_real_price_is_dropped():
    assert parse_items(ITEM.format("0").encode()) == parse_items(ITEM.format("").encode()) == []


def test_promotion():
    xml = """<Root><Promotion><PromotionID>1</PromotionID><ClubID>0 - x</ClubID><PromotionItem><ItemCode>7</ItemCode>
    <RewardType>10</RewardType><MinQty>2.00</MinQty><DiscountedPrice>20.00</DiscountedPrice></PromotionItem></Promotion></Root>"""
    [promo] = parse_promotions(xml.encode())
    assert promo.items == [("7", "10", Decimal("2.00"), Decimal("20.00"))]


def test_only_newest_full_file_and_later_updates():
    names = [f"{kind}7290803800003-000-{store}-{stamp}.gz" for kind, store, stamp in [
        ("PriceFull", "019", "20261222-004100"), ("Price", "019", "20261222-100000"),
        ("PriceFull", "019", "20261223-004032"), ("Price", "019", "20261223-074000"),
        ("Price", "015", "20261223-074000"), ("PromoFull", "019", "20261223-004032")]]
    got = pending([parse_name(n) for n in names], "019", "Price")
    assert [f.name for f in got] == [names[2], names[3]]


def group(code, reward, qty, price, minimum=""):
    return f"""<Group><MinPurchaseAmount>{minimum}</MinPurchaseAmount><PromotionItems><PromotionItem><ItemCode>{code}</ItemCode>
    <RewardType>{reward}</RewardType><MinQty>{qty}</MinQty><DiscountedPrice>{price}</DiscountedPrice></PromotionItem></PromotionItems></Group>"""


def promo(groups, more=""):
    xml = f"<Root><Promotion><PromotionID>1</PromotionID>{more}<Groups>{groups}</Groups></Promotion></Root>"
    return parse_promotions(xml.encode())[0]


def test_one_plus_one_is_two_for_the_price_of_one():
    assert promo(group("7", 0, "1.00", "7.60") + group("7", 1, "1.00", "0.00")).items == [("7", "1", Decimal("2.00"), Decimal("7.60"))]
    assert promo(group("7", 0, "3.00", "6.90") + group("7", 1, "1.00", "0.00")).items == [("7", "1", Decimal("4.00"), Decimal("20.70"))]


def test_unclear_gifts_are_left_out():
    assert promo(group("7", 0, "2.00", "8.00") + group("7", 10, "2.00", "8.00")).items == []


def test_conditions_are_kept():
    p = promo(group("7", 3, "1.00", "4.90", "99.00") + group("0000000000000", 0, "1", ""), "<RedemptionLimit>2</RedemptionLimit>")
    assert (p.min_purchase, p.redemption_limit, len(p.items)) == (Decimal("99.00"), 2, 1)


def test_unit_can_come_from_the_price_per_unit():
    xml = ITEM.format("14.40").replace("<UnitQty>ליטר</UnitQty>", "<UnitQty>לא ידוע</UnitQty><UnitOfMeasure>{}</UnitOfMeasure>")
    assert [parse_items(xml.format(u).encode())[0].unit for u in ("ליטר", '100 מ"ל', 'ק"ג', "לא ידוע")] == ["ליטר", "מיליליטר", "קילוגרם", None]


def test_hours_count_only_when_they_say_something_new():
    times = """<PromotionStartDateTime>2026-12-01T06:00:00</PromotionStartDateTime><PromotionEndDateTime>2026-12-31T23:59:00</PromotionEndDateTime>
    <PromotionStartHour>{}</PromotionStartHour><PromotionEndHour>23:59:00</PromotionEndHour>"""
    assert promo(group("7", 3, "1", "4.90"), times.format("06:00:00")).only_at is None
    assert promo(group("7", 3, "1", "4.90"), times.format("16:00:00")).only_at is not None


def test_known_branches_have_a_name_a_place_and_a_code():
    assert {chain: len(branches) for chain, branches in KNOWN.items()} == {"7290058140886": 97, "7290103152017": 14}
    for branches in KNOWN.values():
        for code, (name, city, _) in branches.items():
            assert len(code) == 3 and name and city
