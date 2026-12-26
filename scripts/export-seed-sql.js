/**
 * 从 src/seed-data.js 生成 Supabase 可执行的 seed SQL。
 *
 *   node scripts/export-seed-sql.js > supabase/seed.sql
 *
 * 用途：不依赖数据库连接即可把演示数据导入 Supabase（通过 MCP / SQL Editor）。
 */
import {
  DEMO_USER,
  SEED_ADDRESSES,
  SEED_ARCHIVE_CARDS,
  SEED_BROWSE_HISTORY,
  SEED_CHATS,
  SEED_ITEMS,
  SEED_ORDERS,
  SEED_POSTS,
  SEED_REVIEWS,
  SEED_SEARCH_HISTORY,
  SEED_SOLD_ITEMS,
  SEED_SUPPORT_THREAD,
  SEED_THREADS,
} from '../src/seed-data.js'

class Raw {
  constructor(sql) {
    this.sql = sql
  }
}

const raw = sql => new Raw(sql)
const ts = n => raw(`now() - interval '${n} seconds'`)

function q(value) {
  if (value instanceof Raw) {
    return value.sql
  }
  if (value === null || value === undefined) {
    return 'null'
  }
  if (typeof value === 'number') {
    return String(value)
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false'
  }
  if (Array.isArray(value)) {
    return `'${JSON.stringify(value).replaceAll('\'', '\'\'')}'::jsonb`
  }
  return `'${String(value).replaceAll('\'', '\'\'')}'`
}

const lines = []
function insert(table, columns, values) {
  lines.push(`insert into public.${table} (${columns.join(', ')}) values (${values.map(q).join(', ')});`)
}

lines.push('-- 由 scripts/export-seed-sql.js 生成，请勿手改')
lines.push('begin;')
lines.push(`truncate table
  public.reviews, public.posts, public.browse_history, public.search_history,
  public.chat_messages, public.chat_threads, public.addresses, public.orders,
  public.archive_cards, public.sold_items, public.items, public.sessions, public.users
  restart identity cascade;`)

insert('users', ['id', 'username', 'password', 'name', 'bio', 'avatar', 'phone', 'email'],
  [1, DEMO_USER.username, DEMO_USER.password, DEMO_USER.name, DEMO_USER.bio, DEMO_USER.avatar, DEMO_USER.phone, DEMO_USER.email])

SEED_ITEMS.forEach((item, index) => {
  insert('items',
    ['id', 'owner_id', 'title', 'cat', 'price', 'swap', 'shipping', 'seller', 'img', 'wanted', 'mine', 'status', 'created_at'],
    [item.id, 1, item.title, item.cat, item.price, item.swap, item.shipping, item.seller, item.img, item.wanted, item.mine, 'onsale', ts(index)])
})

SEED_SOLD_ITEMS.forEach((sold, index) => {
  insert('sold_items', ['owner_id', 'title', 'cat', 'price', 'seller', 'img', 'created_at'],
    [1, sold.title, sold.cat, sold.price, sold.seller, sold.img, ts(index)])
})

SEED_ARCHIVE_CARDS.forEach((card, index) => {
  insert('archive_cards', ['id', 'owner_id', 'name', 'member', 'album', 'meta', 'img', 'state', 'created_at'],
    [card.id, 1, card.name, card.member, card.album, card.meta, card.img, card.state, ts(index)])
})

SEED_ORDERS.forEach((order, index) => {
  insert('orders', ['id', 'buyer_id', 'title', 'price', 'status', 'seller', 'img', 'action', 'created_at'],
    [order.id, 1, order.title, order.price, order.status, order.seller, order.img, order.action, ts(index)])
})

SEED_ADDRESSES.forEach((address, index) => {
  insert('addresses', ['id', 'user_id', 'name', 'phone', 'detail', 'short', 'is_default', 'created_at'],
    [address.id, 1, address.name, address.phone, address.detail, address.short, address.isDefault, ts(index)])
})

const threads = [...SEED_THREADS, SEED_SUPPORT_THREAD]
threads.forEach((thread, index) => {
  insert('chat_threads', ['user_id', 'seller', 'avatar', 'preview', 'time', 'unread', 'item_img', 'created_at'],
    [1, thread.seller, thread.avatar, thread.preview, thread.time, thread.unread, thread.itemImg, ts(index)])
})

let messageIndex = 0
for (const [seller, messages] of Object.entries(SEED_CHATS)) {
  messages.forEach((message, index) => {
    insert('chat_messages', ['id', 'user_id', 'seller', 'from_role', 'text', 'time', 'created_at'],
      [`${seller}-${index}`, 1, seller, message.from, message.text, message.time, ts(messageIndex++)])
  })
}

const now = Date.now()
SEED_SEARCH_HISTORY.forEach((keyword, index) => {
  insert('search_history', ['user_id', 'keyword', 'created_at'], [1, keyword, now - index * 1000])
})

SEED_BROWSE_HISTORY.forEach((itemId, index) => {
  insert('browse_history', ['user_id', 'item_id', 'viewed_at'], [1, itemId, now - index * 1000])
})

SEED_POSTS.forEach((post) => {
  insert('posts', ['user_id', 'text', 'images', 'time', 'likes', 'comments', 'liked'],
    [1, post.text, post.images, post.time, post.likes, post.comments, post.liked])
})

SEED_REVIEWS.forEach((review) => {
  insert('reviews', ['user_id', 'rating', 'text', 'time', 'item'],
    [1, review.rating, review.text, review.time, review.item])
})

for (const [table, column] of [
  ['users', 'id'],
  ['items', 'id'],
  ['sold_items', 'id'],
  ['search_history', 'id'],
  ['posts', 'id'],
  ['reviews', 'id'],
]) {
  lines.push(`select setval(pg_get_serial_sequence('public.${table}', '${column}'), coalesce((select max(${column}) from public.${table}), 1));`)
}

lines.push('commit;')

console.log(lines.join('\n'))
