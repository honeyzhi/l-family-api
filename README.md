# L-FAMILY 后端 API

Node.js 原生 `http` 服务，支持两种数据源：

| 模式 | 触发条件 | 用途 |
|------|---------|------|
| **Supabase Postgres** | 配置了 `SUPABASE_DB_URL` / `DATABASE_URL` | 线上 / 多端共享数据 |
| **本地 SQLite** | 未配置连接串（默认） | 离线开发、测试（`data/l-family.db`） |

Supabase 项目：**L-FAMILY**（`uuavyxvwolqigelsznti`），表结构已通过 `supabase/migrations` 建好，13 张表全部开启 RLS，仅允许 service role / 数据库连接访问。

## 环境要求

- Node.js >= 22.9（当前开发环境 Node 24）
- 连接 Supabase 时需要项目数据库连接串

## 启动

```bash
cd back_end_api
npm install

# 可选：连接 Supabase（不创建 .env 则使用本地 SQLite）
copy .env.example .env   # Windows
# 编辑 .env，填入 SUPABASE_DB_URL

npm start          # 启动 API，默认 http://127.0.0.1:3000
npm run dev        # --watch 开发模式
npm run seed       # 首次初始化数据（已有数据会跳过）
npm run seed:reset # 清空并重新写入演示数据
npm test           # 后端接口集成测试（node:test）
```

端口可用 `PORT` 覆盖。`.env` 由 Node 原生 `--env-file-if-exists` 加载，无需 dotenv。

### 连接 Supabase

在 [Supabase 控制台](https://supabase.com/dashboard/project/uuavyxvwolqigelsznti/settings/database) → Project Settings → Database 复制连接串，写入 `.env`：

```ini
SUPABASE_DB_URL=postgresql://postgres.uuavyxvwolqigelsznti:<密码>@aws-0-eu-west-2.pooler.supabase.com:6543/postgres?uselibpqcompat=true&sslmode=require
```

> 项目位于 AWS `eu-west-2`（伦敦），推荐 Transaction pooler（端口 6543）。
> `pg` 8.23 起 `sslmode=require` 会校验证书链，Supabase 连接池需要 `uselibpqcompat=true` 保持 libpq 语义。
> 填好后运行 `npm start`，服务日志会显示 `（数据库：postgres）`，首次启动会自动写入演示数据。

## Supabase 结构管理

```bash
# SQL 迁移（已应用到项目）
back_end_api/supabase/migrations/20261223000000_init_l_family.sql
back_end_api/supabase/migrations/20261223000001_add_ordering_columns.sql
back_end_api/supabase/migrations/20261223000002_add_foreign_key_indexes.sql

# 从 seed-data.js 重新生成可导入 Supabase SQL Editor 的完整种子
npm run export:seed
```

如果暂时不想给后端数据库密码，也可以直接在 Supabase Dashboard → SQL Editor 执行 `supabase/seed.sql` 灌入演示数据。

## 收藏图片导入

`图片/` 目录里的收藏图（按成员、品类分文件夹）可以一键导入图鉴：

```bash
node scripts/import-collection.js      # 导入图片 → 图鉴
node scripts/derive-market-content.js   # 从图鉴派生逛逛商品 / 动态
npm run seed:reset                     # 同步到当前数据库（Supabase 或 SQLite）
```

脚本会自动去重、压缩到 560px 宽，并生成三份产物：

- `frond_end/src/static/images/lf/collection/*.jpg`（压缩后的图片）
- `frond_end/src/data/collection.ts`（前端图鉴目录）
- `back_end_api/src/seed-collection.js`（后端种子数据）

## 数据库模型

| 表 | 说明 |
|----|------|
| `users` / `sessions` | 应用自有账号与登录会话 |
| `items` / `sold_items` | 在售商品、已成交记录 |
| `archive_cards` | 小卡图鉴与拥有状态 |
| `orders` | 订单与评价状态 |
| `addresses` | 收货地址 |
| `chat_threads` / `chat_messages` | 聊天会话与消息 |
| `search_history` / `browse_history` | 搜索与浏览记录 |
| `posts` / `reviews` | 动态与评价 |

## 账号

| 场景 | 账号 | 凭证 |
|------|------|------|
| 小程序验证码登录 | 任意手机号 / 邮箱 | `888666` |
| 小程序账号密码登录 | `demo` | `123456` |
| 管理后台超级管理员 | `2969768753@qq.com`（或 `2969768753`） | 与小程序注册密码一致 |

未登录时小程序接口回退到演示用户（单用户演示模式），登录后使用 `Authorization: Bearer <token>`。

## 管理后台（back_end）

管理后台使用独立 RBAC（`admin_*` 表），小程序真实注册用户 `2969768753@qq.com` 已绑定 `R_SUPER` 超级管理员，演示管理员账号已清理。

同步菜单与超级管理员到当前数据库：

```bash
npm run admin:sync
```

管理端业务接口（均需后台登录态与菜单/按钮权限）：

| 模块 | 接口 |
|------|------|
| 控制台 | `GET /api/admin/dashboard/stats` |
| 小程序用户 | `GET /api/admin/app-users` |
| 商品 | `GET/PUT/DELETE /api/admin/items[/:id]` |
| 订单 | `GET/PUT/DELETE /api/admin/orders[/:id]` |
| 图鉴 | `GET /api/admin/archive-cards`、`PUT /api/admin/archive-cards/:id/state` |
| 动态与评价 | `GET/DELETE /api/admin/posts[/:id]`、`GET/DELETE /api/admin/reviews[/:id]` |
| 聊天会话 | `GET /api/admin/chats` |
| RBAC | `/api/admin/login`、`/logout`、`/user/info`、`/users`、`/roles`、`/menus` |

## 响应格式

成功：

```json
{ "code": 200, "msg": "ok", "data": {} }
```

失败：

```json
{ "code": 404, "msg": "商品不存在", "data": null }
```

前端 `src/http/http.ts` 已按此约定拆包：HTTP 2xx 且 `code` 为 0/200 时直接返回 `data`。

## 接口一览

| 模块 | 方法与路径 | 说明 |
|------|-----------|------|
| 健康检查 | `GET /api/health` | 服务与当前数据库类型 |
| 启动数据 | `GET /api/bootstrap` | 一次性拉取前端 store 全部数据 |
| 认证 | `POST /api/auth/login` | 验证码或账号密码登录 |
| 认证 | `POST /api/auth/register` | 注册 |
| 认证 | `GET /api/auth/me` | 当前用户 |
| 认证 | `POST /api/auth/logout` | 退出登录 |
| 资料 | `GET /api/profile` / `PUT /api/profile` | 读取 / 修改昵称、签名、头像 |
| 商品 | `GET /api/items?cat=&keyword=&wanted=1&mine=1&swap=1` | 列表与筛选 |
| 商品 | `GET /api/items/:id` | 详情 |
| 商品 | `POST /api/items` | 发布闲置 |
| 商品 | `PUT /api/items/:id` | 编辑 |
| 商品 | `DELETE /api/items/:id` | 下架 |
| 商品 | `POST /api/items/:id/wanted` | 想要 / 取消想要（兼容 `PATCH`） |
| 图鉴 | `GET /api/archive-cards?member=&album=&state=` | 卡面列表 |
| 图鉴 | `POST /api/archive-cards/:id/state` | 修改拥有状态（兼容 `PATCH`） |
| 订单 | `GET /api/orders?status=` / `POST /api/orders` | 列表 / 下单 |
| 订单 | `PUT /api/orders/:id` | 更新状态（兼容 `PATCH`） |
| 订单 | `POST /api/orders/:id/review` | 评价并完成订单 |
| 地址 | `GET/POST /api/addresses` | 列表 / 新增 |
| 地址 | `PUT /api/addresses/:id` / `DELETE /api/addresses/:id` | 编辑 / 删除 |
| 地址 | `POST /api/addresses/:id/default` | 设为默认（兼容 `PATCH`） |
| 聊天 | `GET /api/chats/threads` | 会话列表 |
| 聊天 | `GET/POST /api/chats/:seller/messages` | 消息列表 / 发送消息 |
| 聊天 | `POST /api/chats/threads/:seller/read` | 标记已读（兼容 `PATCH`） |
| 搜索 | `GET/POST/DELETE /api/search-history` | 历史搜索 |
| 浏览 | `GET/POST /api/browse-history` | 浏览记录 |
| 动态 | `GET/POST /api/posts` / `POST /api/posts/:id/like` | 动态与点赞 |
| 评价 | `GET/POST /api/reviews` | 评价列表 / 新增 |

> 小程序端 `wx.request` 不支持 `PATCH`，因此前端统一使用 `POST` / `PUT`；后端同时保留 `PATCH` 以兼容 REST 调试。

> 本项目是演示性质的单用户应用：密码明文存储、无频率限制，请勿直接用于生产环境。

## 前端对接

`frond_end` 的请求层无需新增依赖：

- 开发环境地址：`frond_end/env/.env.development` 中的 `VITE_SERVER_BASEURL = 'http://127.0.0.1:3000'`
- 接口定义：`frond_end/src/api/lf.ts`
- 启动时同步：`frond_end/src/App.vue` 的 `onLaunch` 调用 `useLfStore().hydrate()`
- 表单写库由 `frond_end/src/store/lf.ts` 统一完成（乐观更新 + 后台同步，后端不可用时保留本地效果）

真机调试时请把 `127.0.0.1` 换成电脑的局域网 IP，并在微信开发者工具中关闭域名校验。
