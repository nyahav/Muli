-- Safe to run again: everything is "if not exists".
create extension if not exists pg_trgm;

-- Prices (written only by services/prices)
create table if not exists branches (
  id text primary key,                 -- '<chain>-<store>'
  chain_id text not null,
  store_code text not null,
  name text not null,
  address text,
  unique (chain_id, store_code)
);
create table if not exists chain_items (
  id bigint generated always as identity primary key,
  chain_id text not null,
  item_code text not null,
  is_barcode boolean not null,
  name text not null,
  manufacturer text,
  unit text,
  quantity numeric(12,3),
  is_weighted boolean not null,
  unique (chain_id, item_code)
);
create index if not exists chain_items_name_trgm on chain_items using gin (name gin_trgm_ops);
create table if not exists prices (
  branch_id text references branches,
  chain_item_id bigint references chain_items,
  price numeric(10,2) not null,
  unit_price numeric(10,2),
  last_sale_at timestamp,              -- Israel time, as published
  updated_at timestamp not null,
  primary key (branch_id, chain_item_id)
);
-- One row per change, so 90 days of history stay small.
create table if not exists price_changes (
  branch_id text references branches,
  chain_item_id bigint references chain_items,
  price numeric(10,2) not null,
  valid_from timestamp not null,
  primary key (branch_id, chain_item_id, valid_from)
);
create table if not exists promotions (
  branch_id text references branches,
  promotion_id text,
  description text not null,
  starts_at timestamp,
  ends_at timestamp,
  audience text not null,              -- '0 - כלל הלקוחות' = everyone
  is_coupon boolean not null,
  primary key (branch_id, promotion_id)
);
create table if not exists promotion_items (
  branch_id text,
  promotion_id text,
  item_code text,
  reward_type text,
  min_qty numeric(10,3),
  discounted_price numeric(10,2),
  primary key (branch_id, promotion_id, item_code),
  foreign key (branch_id, promotion_id) references promotions on delete cascade
);
create table if not exists price_files (
  file_name text primary key,
  item_count int not null,
  loaded_at timestamptz not null default now()
);

-- Muli (written only by apps/web)
create table if not exists accounts (
  id bigint generated always as identity primary key,
  home_branch_id text references branches,
  created_at timestamptz not null default now()
);
create table if not exists users (
  id bigint generated always as identity primary key,
  account_id bigint not null references accounts on delete cascade,
  phone_hash text not null unique,     -- the number itself is never stored
  created_at timestamptz not null default now()
);
create table if not exists inbound_messages (
  id bigint generated always as identity primary key,
  wa_message_id text not null unique,
  user_id bigint not null references users on delete cascade,
  type text not null,
  body text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create table if not exists baskets (
  id bigint generated always as identity primary key,
  account_id bigint not null references accounts on delete cascade,
  status text not null default 'open' check (status in ('open','shopping','done')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index if not exists one_active_basket on baskets (account_id) where status <> 'done';
create table if not exists basket_items (
  id bigint generated always as identity primary key,
  basket_id bigint not null references baskets on delete cascade,
  item_key text not null,              -- catalog name, or the cleaned text
  raw_text text not null,
  name text not null,
  department text not null,
  quantity numeric(10,3) not null default 1,
  unit text not null default 'unit',
  optional boolean not null default false,
  unique (basket_id, item_key)
);
