-- 任务一：全站共享卡池 + 个人图鉴状态
-- 与 back_end_api/src/schema.sql 保持一致。

create table if not exists public.card_catalog (
  id text primary key,
  name text not null,
  member text not null default '',
  album text not null default '',
  version text not null default '',
  card_no text not null default '',
  size_mm text not null default '',
  img text not null default '',
  meta text not null default '',
  created_at timestamptz not null default now()
);

alter table public.archive_cards
  add column if not exists catalog_id text references public.card_catalog (id) on delete set null;

alter table public.archive_cards drop constraint if exists archive_cards_state_check;
alter table public.archive_cards
  add constraint archive_cards_state_check
  check (state in ('owned', 'wanted', 'duplicate', 'none'));

create index if not exists idx_archive_cards_owner_catalog on public.archive_cards (owner_id, catalog_id);

alter table public.card_catalog enable row level security;
revoke all on public.card_catalog from anon, authenticated;
