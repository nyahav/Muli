-- Private links to the list page, sessions, and ticking items off.
alter table basket_items add column if not exists checked_at timestamptz;

create table if not exists web_links (
  token_hash text primary key,         -- the link itself is never stored
  account_id bigint not null references accounts on delete cascade,
  expires_at timestamptz not null
);
create table if not exists web_sessions (
  session_hash text primary key,
  account_id bigint not null references accounts on delete cascade,
  expires_at timestamptz not null
);
create index if not exists web_links_account on web_links (account_id);
create index if not exists web_sessions_account on web_sessions (account_id);
