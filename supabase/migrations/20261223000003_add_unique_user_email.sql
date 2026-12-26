-- 邮箱注册：同一邮箱只能绑定一个账号
create unique index if not exists idx_users_email_unique on public.users (email) where email is not null;
