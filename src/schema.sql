CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL DEFAULT '123456',
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  phone TEXT,
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 品类与发布表单动态字段定义
CREATE TABLE IF NOT EXISTS categories (
  name TEXT PRIMARY KEY,
  icon TEXT NOT NULL DEFAULT '',
  fields_json TEXT NOT NULL DEFAULT '[]',
  sort INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  cat TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  swap INTEGER NOT NULL DEFAULT 0,
  shipping TEXT NOT NULL DEFAULT '包邮',
  seller TEXT NOT NULL,
  img TEXT NOT NULL DEFAULT '',
  wanted INTEGER NOT NULL DEFAULT 0,
  mine INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'onsale',
  catalog_id TEXT REFERENCES card_catalog(id) ON DELETE SET NULL,
  condition TEXT NOT NULL DEFAULT '',
  attrs TEXT NOT NULL DEFAULT '{}',
  images TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 每个用户的「想要」独立记录，避免全局 wanted 布尔互相覆盖
CREATE TABLE IF NOT EXISTS item_wants (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS sold_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  cat TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  seller TEXT NOT NULL,
  img TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 全站共享小卡卡池：重复卡只存一份，用户个人状态在 archive_cards
CREATE TABLE IF NOT EXISTS card_catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  member TEXT NOT NULL DEFAULT '',
  album TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  card_no TEXT NOT NULL DEFAULT '',
  size_mm TEXT NOT NULL DEFAULT '',
  img TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS archive_cards (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  catalog_id TEXT REFERENCES card_catalog(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  member TEXT NOT NULL,
  album TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '',
  img TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'none' CHECK (state IN ('owned', 'wanted', 'duplicate', 'none')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_archive_cards_owner_catalog ON archive_cards (owner_id, catalog_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id INTEGER,
  title TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  seller TEXT NOT NULL,
  img TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL DEFAULT '',
  rating INTEGER,
  review TEXT,
  anonymous INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS addresses (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  detail TEXT NOT NULL,
  short TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chat_threads (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  preview TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  unread INTEGER NOT NULL DEFAULT 0,
  item_img TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, seller)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller TEXT NOT NULL,
  from_role TEXT NOT NULL CHECK (from_role IN ('me', 'peer')),
  text TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text',
  img TEXT NOT NULL DEFAULT '',
  item_id INTEGER,
  amount REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS search_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  keyword TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, keyword)
);

CREATE TABLE IF NOT EXISTS browse_history (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  images TEXT NOT NULL DEFAULT '[]',
  time TEXT NOT NULL DEFAULT '',
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  liked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT,
  rating INTEGER NOT NULL DEFAULT 5,
  text TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  item TEXT NOT NULL DEFAULT '',
  anonymous INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_items_owner ON items (owner_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders (buyer_id, status);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON chat_messages (user_id, seller, created_at);
CREATE INDEX IF NOT EXISTS idx_reviews_user ON reviews (user_id);

-- ---------------------------------------------------------------------------
-- 后台管理 RBAC（admin_* 表只服务 Art Design Pro 管理后台，与应用用户表 users 隔离）
-- 为了同时兼容 SQLite 与 PostgreSQL，布尔值统一用 INTEGER 0/1，时间统一存 ISO 字符串。
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT,
  phone TEXT,
  gender TEXT NOT NULL DEFAULT '男',
  avatar TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '1',
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_name TEXT NOT NULL,
  role_code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_user_roles (
  user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS admin_menus (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id INTEGER REFERENCES admin_menus(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'menu' CHECK (type IN ('dir', 'menu', 'button')),
  name TEXT NOT NULL UNIQUE,
  path TEXT NOT NULL DEFAULT '',
  component TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '',
  auth_mark TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  is_hide INTEGER NOT NULL DEFAULT 0,
  is_hide_tab INTEGER NOT NULL DEFAULT 0,
  keep_alive INTEGER NOT NULL DEFAULT 0,
  fixed_tab INTEGER NOT NULL DEFAULT 0,
  link TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_role_menus (
  role_id INTEGER NOT NULL REFERENCES admin_roles(id) ON DELETE CASCADE,
  menu_id INTEGER NOT NULL REFERENCES admin_menus(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, menu_id)
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_menus_parent ON admin_menus (parent_id);
CREATE INDEX IF NOT EXISTS idx_admin_user_roles_user ON admin_user_roles (user_id);
CREATE INDEX IF NOT EXISTS idx_admin_user_roles_role ON admin_user_roles (role_id);
CREATE INDEX IF NOT EXISTS idx_admin_role_menus_role ON admin_role_menus (role_id);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions (user_id);

-- 后台操作日志与举报审核
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  admin_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  handled_by INTEGER,
  handled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON admin_audit_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at);
