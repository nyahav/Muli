-- More chains and branches. Written only by services/prices, like the rest of the prices.
create table if not exists chains (
  id text primary key,
  name text not null
);
insert into chains values ('7290803800003', 'יוחננוף'), ('7290058140886', 'רמי לוי'), ('7290103152017', 'אושר עד')
  on conflict (id) do update set name = excluded.name;
alter table branches add column if not exists city text;
create index if not exists chain_items_code on chain_items (item_code);

-- Same as in 006, and it also reads the other chains: they write "0" for everyone, and a tiny amount for "any weight".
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
    when i.reward_type in ('1', '10') and c.is_weighted and i.min_qty < 0.1 then 1
    when i.reward_type in ('1', '10') and c.is_weighted and i.min_qty <> 1 and i.min_qty >= 0.1 then i.min_qty
    when i.reward_type in ('1', '10') and not c.is_weighted and i.min_qty >= 1 and i.min_qty = trunc(i.min_qty) then i.min_qty
  end as qty) o
where (r.audience = '0' or r.audience like '0 %') and not r.is_coupon and r.min_purchase is null and r.only_at is null
  -- Some club, coupon and minimum purchase offers say so only in the text.
  and r.description !~ 'מועד|קופון|שובר|קיזוז|מעל \d'
  and (now() at time zone 'Asia/Jerusalem') between r.starts_at and r.ends_at
  and i.discounted_price > 0 and i.discounted_price < p.price * o.qty;
