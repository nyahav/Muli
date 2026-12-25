-- Personal agents, such as Muse or Claude, that may read a person's lists. Only hashes are kept.
create table if not exists agent_keys (
  id bigint generated always as identity primary key,
  key_hash text not null unique,
  account_id bigint not null references accounts on delete cascade,
  name text not null,
  can_write boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()   -- a connection nobody used for 90 days is over
);
create index if not exists agent_keys_account on agent_keys (account_id);

-- What Muli says in WhatsApp, to prove at the browser who is connecting. Once, for ten minutes.
create table if not exists agent_codes (
  account_id bigint primary key references accounts on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null
);

-- OAuth: what the agent trades for its key, a moment after the person agreed.
create table if not exists agent_grants (
  grant_hash text primary key,
  account_id bigint not null references accounts on delete cascade,
  client_id text not null,
  name text not null,
  can_write boolean not null,
  redirect_uri text not null,
  challenge text not null,
  expires_at timestamptz not null
);
