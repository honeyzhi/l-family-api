-- 覆盖外键索引（Supabase performance advisor 建议）
create index if not exists idx_addresses_user on public.addresses (user_id);
create index if not exists idx_posts_user on public.posts (user_id);
create index if not exists idx_sessions_user on public.sessions (user_id);
create index if not exists idx_sold_items_owner on public.sold_items (owner_id);
