-- Which product a household means by a word, so we ask only once.
create table if not exists preferences (
  account_id bigint not null references accounts on delete cascade,
  item_key text not null,
  chain_item_id bigint not null references chain_items,
  updated_at timestamptz not null default now(),
  primary key (account_id, item_key)
);
create index if not exists promotion_items_item on promotion_items (branch_id, item_code);
