-- Conditions that decide whether everyone really gets a promotion.
alter table promotions add column if not exists min_purchase numeric(10,2);  -- only above this basket total
alter table promotions add column if not exists redemption_limit int;        -- times per purchase, null = no limit
alter table promotions add column if not exists only_at text;                -- certain days or hours

-- Promotions anyone gets today with no conditions: "qty" of the item (or kilos) for "total".
-- Reward types, checked against the chain's own discount rates: 3 and 2 are a price per unit, 1 and 10 a price for the quantity.
create or replace view offers as
select r.branch_id, r.promotion_id, r.description, r.starts_at, r.ends_at, r.redemption_limit,
       c.id as chain_item_id, o.qty, i.discounted_price as total
from promotions r
join branches b on b.id = r.branch_id
join promotion_items i using (branch_id, promotion_id)
join chain_items c on c.chain_id = b.chain_id and c.item_code = i.item_code
join prices p on p.branch_id = r.branch_id and p.chain_item_id = c.id
cross join lateral (select case
    when i.reward_type in ('2', '3') and i.min_qty <= 1 then 1
    when i.reward_type in ('1', '10') and c.is_weighted and i.min_qty <> 1 and i.min_qty >= 0.1 then i.min_qty
    when i.reward_type in ('1', '10') and not c.is_weighted and i.min_qty >= 1 and i.min_qty = trunc(i.min_qty) then i.min_qty
  end as qty) o
where r.audience like '0 %' and not r.is_coupon and r.min_purchase is null and r.only_at is null
  -- The chain marks some club and coupon offers as open to all, and says so only in the text.
  and r.description !~ 'מועד|קופון|שובר|קיזוז'
  and (now() at time zone 'Asia/Jerusalem') between r.starts_at and r.ends_at
  and i.discounted_price > 0 and i.discounted_price < p.price * o.qty;

-- Optional: where a household buys what it doesn't buy at the supermarket.
create table if not exists suppliers (
  account_id bigint not null references accounts on delete cascade,
  name text not null,
  departments text[] not null,
  primary key (account_id, name)
);
-- One item that goes against its department. A null supplier means the supermarket.
create table if not exists supplier_items (
  account_id bigint not null references accounts on delete cascade,
  item_key text not null,
  supplier text,
  primary key (account_id, item_key),
  foreign key (account_id, supplier) references suppliers on delete cascade
);
