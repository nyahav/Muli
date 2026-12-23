-- Recipes a household saved, the ones in the current basket, and the one being discussed in chat.
create table if not exists recipes (
  id bigint generated always as identity primary key,
  account_id bigint not null references accounts on delete cascade,
  name_key text not null,              -- so "השקשוקה" finds "שקשוקה"
  recipe jsonb not null,
  updated_at timestamptz not null default now(),
  unique (account_id, name_key)
);
create table if not exists basket_recipes (
  id bigint generated always as identity primary key,
  basket_id bigint not null references baskets on delete cascade,
  name text not null,
  servings int not null,
  parts jsonb not null                 -- [{key, name, quantity, unit}]: exactly what this recipe added
);
create index if not exists basket_recipes_basket on basket_recipes (basket_id);
create table if not exists recipe_drafts (
  account_id bigint primary key references accounts on delete cascade,
  code text not null,                  -- ties a button to this draft, so an old button does nothing
  dishes jsonb not null,
  created_at timestamptz not null default now()
);
-- False when only a recipe asked for the item, so removing the recipe can remove it.
alter table basket_items add column if not exists asked boolean not null default true;
-- How many people this household usually cooks for.
alter table accounts add column if not exists servings int;
