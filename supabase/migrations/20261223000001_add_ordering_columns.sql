-- 为稳定排序补充时间列（与 back_end_api SQLite 结构保持一致）
alter table public.chat_threads add column if not exists created_at timestamptz not null default now();
alter table public.archive_cards add column if not exists created_at timestamptz not null default now();

create index if not exists idx_threads_created on public.chat_threads (user_id, created_at);
create index if not exists idx_cards_created on public.archive_cards (owner_id, created_at);
