-- One dinner per day. A day's dish keeps its own amounts and what is already at home.
create table if not exists meal_plans (
  account_id bigint not null references accounts on delete cascade,
  day date not null,
  dish jsonb not null,
  suggested boolean not null,          -- true: Muli's idea, so "something else" may replace it
  listed boolean not null default false, -- its ingredients were added to the list
  primary key (account_id, day)
);
-- Set when a recipe in the basket came from the weekly plan, so two shakshukas in one week both count.
alter table basket_recipes add column if not exists plan_day date;
-- What the open question in chat is about: 'recipe' or 'week'.
alter table recipe_drafts add column if not exists kind text not null default 'recipe';
