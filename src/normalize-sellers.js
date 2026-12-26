import { all, run } from './db.js'

/**
 * 修正历史演示数据：商品 seller 必须与 owner_id 对应的真实用户昵称一致。
 *
 * 早期种子数据（src/seed-market.js、supabase/seed.sql）把模板里的虚拟卖家名
 * （糖罐克拉酱 / 小卡收纳中 / 发光物小铺 等）写进了 items.seller，但 owner_id
 * 全部指向真实小程序账号。于是按 owner_id 取「TA 的在售闲置」时，用户主页里
 * 会出现显示成别人名字的商品。
 *
 * 幂等，可在服务启动时执行；SQLite 与 Postgres 共用同一套相关子查询写法。
 * 返回被修正的商品数量。
 */
export async function normalizeItemSellers() {
  const mismatched = await all(`
    SELECT i.id, i.seller, u.name AS owner_name
    FROM items i JOIN users u ON u.id = i.owner_id
    WHERE i.seller IS NULL OR i.seller <> u.name
  `)
  if (mismatched.length === 0) {
    return 0
  }
  await run(`
    UPDATE items
       SET seller = (SELECT name FROM users WHERE users.id = items.owner_id)
     WHERE owner_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM users WHERE users.id = items.owner_id)
  `)
  return mismatched.length
}
