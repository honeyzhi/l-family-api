import { seedAdminIfEmpty } from './admin/seed.js'
import { ensureUserArchiveCards } from './archive-init.js'
import { backfillItemAttributes, buildItemAttrs } from './backfill-items.js'
import { all, dialect, get, initSchema, run, transaction } from './db.js'
import { CARD_CATALOG, ensureCardCatalog } from './seed-catalog.js'
import { ensureCategories } from './seed-categories.js'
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
} from './seed-data.js'

const TABLES = [
  'reviews',
  'posts',
  'browse_history',
  'search_history',
  'chat_messages',
  'chat_threads',
  'addresses',
  'orders',
  'archive_cards',
  'card_catalog',
  'sold_items',
  'item_wants',
  'items',
  'categories',
  'sessions',
  'users',
  'admin_sessions',
  'admin_role_menus',
  'admin_user_roles',
  'admin_menus',
  'admin_roles',
  'admin_users',
]

async function resetData() {
  if (dialect === 'postgres') {
    await run(`TRUNCATE TABLE ${TABLES.map(table => `public.${table}`).join(', ')} RESTART IDENTITY CASCADE`)
    return
  }
  for (const table of TABLES) {
    await run(`DELETE FROM ${table}`)
  }
  await run('DELETE FROM sqlite_sequence')
}

/** Postgres identity 序列在显式 id 插入后需要手动校准 */
async function syncSequences() {
  if (dialect !== 'postgres') {
    return
  }
  for (const [table, column] of [
    ['users', 'id'],
    ['items', 'id'],
    ['sold_items', 'id'],
    ['search_history', 'id'],
    ['posts', 'id'],
    ['reviews', 'id'],
    ['admin_users', 'id'],
    ['admin_roles', 'id'],
    ['admin_menus', 'id'],
  ]) {
    await run(
      `SELECT setval(pg_get_serial_sequence('public.${table}', '${column}'), coalesce((SELECT max(${column}) FROM public.${table}), 1))`,
    )
  }
}

/**
 * 首次启动（或 --reset）时写入初始数据。
 * @returns 是否写入了数据
 */
export async function seedIfEmpty({ reset = false } = {}) {
  initSchema()

  if (reset) {
    await resetData()
  }

  // 全站共享卡池、品类与后台 RBAC 独立判断，已有应用数据的库也会补齐
  await ensureCardCatalog()
  await ensureCategories()
  const adminSeeded = await seedAdminIfEmpty()

  const row = await get('SELECT COUNT(*) AS count FROM users')
  if (Number(row.count) > 0) {
    // 旧账号兜底补齐个人图鉴状态与 catalog_id 关联（幂等）
    const users = await all('SELECT id FROM users')
    for (const user of users) {
      await ensureUserArchiveCards(user.id)
    }
    await backfillItemAttributes()
    return adminSeeded
  }

  await transaction(async () => {
    const now = Date.now()
    const stamp = index => new Date(now - index * 1000).toISOString()

    const userRes = await run(
      `INSERT INTO users (username, password, name, bio, avatar, phone, email)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      DEMO_USER.username,
      DEMO_USER.password,
      DEMO_USER.name,
      DEMO_USER.bio,
      DEMO_USER.avatar,
      DEMO_USER.phone,
      DEMO_USER.email,
    )
    const userId = Number(userRes.lastInsertRowid)

    // 种子商品按图片关联共享卡池，补齐 catalog_id / condition / attrs 动态属性
    const catalogByImg = new Map(CARD_CATALOG.map(card => [card.img, card]))
    for (const [index, item] of SEED_ITEMS.entries()) {
      const catalog = catalogByImg.get(item.img)
      const attrs = buildItemAttrs(item.cat, catalog)
      await run(
        `INSERT INTO items
           (id, owner_id, title, cat, price, swap, shipping, seller, img, wanted, mine,
            catalog_id, condition, attrs, images, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        item.id, userId, item.title, item.cat, item.price,
        // 种子商品的 seller 是模板虚拟卖家名，统一改为所属真实用户昵称
        item.swap, item.shipping, DEMO_USER.name, item.img,
        item.wanted, item.mine, catalog?.id || null, '几乎全新',
        JSON.stringify(attrs), '[]', stamp(index),
      )
    }

    for (const sold of SEED_SOLD_ITEMS) {
      await run(
        `INSERT INTO sold_items (owner_id, title, cat, price, seller, img) VALUES (?, ?, ?, ?, ?, ?)`,
        userId, sold.title, sold.cat, sold.price, sold.seller, sold.img,
      )
    }

    for (const [index, card] of SEED_ARCHIVE_CARDS.entries()) {
      await run(
        `INSERT INTO archive_cards (id, owner_id, catalog_id, name, member, album, meta, img, state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        card.id, userId, card.id, card.name, card.member, card.album, card.meta, card.img, card.state, stamp(index),
      )
    }

    for (const [index, order] of SEED_ORDERS.entries()) {
      await run(
        `INSERT INTO orders (id, buyer_id, title, price, status, seller, img, action, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        order.id, userId, order.title, order.price, order.status, order.seller, order.img,
        order.action, stamp(index),
      )
    }

    for (const [index, address] of SEED_ADDRESSES.entries()) {
      await run(
        `INSERT INTO addresses (id, user_id, name, phone, detail, short, is_default, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        address.id, userId, address.name, address.phone, address.detail, address.short,
        address.isDefault, stamp(index),
      )
    }

    const allThreads = [...SEED_THREADS, SEED_SUPPORT_THREAD]
    for (const [index, thread] of allThreads.entries()) {
      await run(
        `INSERT INTO chat_threads (user_id, seller, avatar, preview, time, unread, item_img, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        userId, thread.seller, thread.avatar, thread.preview, thread.time,
        thread.unread, thread.itemImg, stamp(index),
      )
    }

    for (const [seller, messages] of Object.entries(SEED_CHATS)) {
      for (const [index, message] of messages.entries()) {
        await run(
          `INSERT INTO chat_messages (id, user_id, seller, from_role, text, time)
           VALUES (?, ?, ?, ?, ?, ?)`,
          `${seller}-${index}`, userId, seller, message.from, message.text, message.time,
        )
      }
    }

    for (const [index, keyword] of SEED_SEARCH_HISTORY.entries()) {
      await run(
        'INSERT INTO search_history (user_id, keyword, created_at) VALUES (?, ?, ?)',
        userId, keyword, now - index * 1000,
      )
    }

    for (const [index, itemId] of SEED_BROWSE_HISTORY.entries()) {
      await run(
        'INSERT INTO browse_history (user_id, item_id, viewed_at) VALUES (?, ?, ?)',
        userId, itemId, now - index * 1000,
      )
    }

    for (const post of SEED_POSTS) {
      await run(
        `INSERT INTO posts (user_id, text, images, time, likes, comments, liked)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        userId, post.text, JSON.stringify(post.images), post.time, post.likes,
        post.comments, post.liked,
      )
    }

    for (const review of SEED_REVIEWS) {
      await run(
        `INSERT INTO reviews (user_id, rating, text, time, item) VALUES (?, ?, ?, ?, ?)`,
        userId, review.rating, review.text, review.time, review.item,
      )
    }
  })

  await syncSequences()
  return true
}

// 直接运行：node src/seed.js [--reset]
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const reset = process.argv.includes('--reset')
  const seeded = await seedIfEmpty({ reset })
  console.log(seeded ? '初始数据已写入数据库' : '数据库已有数据，跳过（需要重置请运行 npm run seed:reset）')
}
