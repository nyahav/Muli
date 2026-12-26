-- What a household really bought, from receipts they sent. Only the date, the shop, the products and what was paid:
-- never the name, the club number, the card or the link, which opens the whole receipt without a password.
create table if not exists receipts (
  id bigint generated always as identity primary key,
  account_id bigint not null references accounts on delete cascade,
  source_hash text not null,           -- so the same receipt counts once
  chain_id text not null references chains,
  branch_id text references branches,
  bought_at timestamp not null,        -- Israel time
  total numeric(10,2) not null,
  saved_at timestamptz not null default now(),
  unique (account_id, source_hash)
);
create table if not exists receipt_items (
  receipt_id bigint not null references receipts on delete cascade,
  position int not null,
  item_code text not null,
  name text not null,                  -- as the shop wrote it. What it is gets worked out when reading, so it can improve
  quantity numeric(10,3) not null,     -- packages, or kilos
  is_weighted boolean not null,
  paid numeric(10,2) not null,         -- after discounts
  primary key (receipt_id, position)
);
-- "This is not something we usually buy."
create table if not exists not_usual (
  account_id bigint not null references accounts on delete cascade,
  item_key text not null,
  primary key (account_id, item_key)
);
