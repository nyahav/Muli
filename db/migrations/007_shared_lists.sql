-- Shared lists, next to everyone's private one. An account stays one person's: their private list, recipes, week,
-- suppliers and product choices. A shared list belongs to no account, so nobody on it can reach another member's things.
-- The version before this one keeps working, and simply doesn't see shared lists.
create table if not exists lists (
  id bigint generated always as identity primary key,
  name text not null,
  max_claims int default 1 check (max_claims > 0), -- how many people may sign up for one item. Null is no limit
  created_at timestamptz not null default now()
);
create table if not exists list_members (
  list_id bigint not null references lists on delete cascade,
  user_id bigint not null references users on delete cascade,
  joined_at timestamptz not null default clock_timestamp(), -- the earliest member manages the list
  seen_at timestamptz not null default clock_timestamp(),   -- up to here they heard what the others did
  primary key (list_id, user_id)
);
create index if not exists list_members_user on list_members (user_id);

-- One link for everyone it is passed on to, until it ends or is cancelled.
create table if not exists invites (
  code_hash text primary key,          -- the code itself is never stored
  list_id bigint not null references lists on delete cascade,
  created_by bigint not null references users on delete cascade,
  expires_at timestamptz not null
);
create index if not exists invites_list on invites (list_id);

alter table users add column if not exists name text;    -- from their WhatsApp profile, kept only while others on a list see it
alter table users add column if not exists notice text;  -- told once, with their next answer. Never holds a person's name

-- A basket is either someone's own or a shared list's.
alter table baskets alter column account_id drop not null;
alter table baskets add column if not exists list_id bigint references lists on delete cascade;
alter table baskets add constraint one_owner check (num_nonnulls(account_id, list_id) = 1);
create unique index if not exists one_active_list_basket on baskets (list_id) where status <> 'done';

-- Whoever the current transaction works for. Set by lib/lists.ts, so nobody has to pass it along.
create or replace function muli_user() returns bigint language sql stable as
$$ select nullif(current_setting('muli.user', true), '')::bigint $$;
alter table basket_items add column if not exists added_by bigint references users on delete set null;
alter table basket_items add column if not exists added_at timestamptz not null default now();
alter table basket_items alter column added_by set default muli_user();
alter table basket_items alter column added_at set default clock_timestamp();
create index if not exists basket_items_added_by on basket_items (added_by);

-- "ביצים - יהב": who brings an item of a shared list.
create table if not exists item_claims (
  item_id bigint not null references basket_items on delete cascade,
  user_id bigint not null references users on delete cascade,
  claimed_at timestamptz not null, -- when they wrote it, not when it was handled
  primary key (item_id, user_id)
);
create index if not exists item_claims_user on item_claims (user_id);

-- The open question in chat can be about a shared list: its recipe, or closing, leaving, deleting, removing and joining.
alter table recipe_drafts add column if not exists list_id bigint references lists on delete cascade;
