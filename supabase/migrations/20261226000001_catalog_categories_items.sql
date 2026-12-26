-- 任务二/三/四：出物关联卡池、品类动态属性、多用户想要记录

create table if not exists public.categories (
  name text primary key,
  icon text not null default '',
  fields_json text not null default '[]',
  sort integer not null default 0,
  enabled integer not null default 1
);

alter table public.items
  add column if not exists catalog_id text references public.card_catalog (id) on delete set null,
  add column if not exists "condition" text not null default '',
  add column if not exists attrs text not null default '{}',
  add column if not exists images text not null default '[]';

-- 品类由 categories 表维护，放宽初始的 4 类硬约束
alter table public.items drop constraint if exists items_cat_check;

create table if not exists public.item_wants (
  user_id bigint not null references public.users (id) on delete cascade,
  item_id bigint not null references public.items (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

create index if not exists idx_items_catalog on public.items (catalog_id);
create index if not exists idx_item_wants_item on public.item_wants (item_id);

alter table public.categories enable row level security;
alter table public.item_wants enable row level security;
revoke all on public.categories, public.item_wants from anon, authenticated;
