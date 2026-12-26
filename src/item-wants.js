import { all, get, run } from './db.js'
import { mapItem } from './mappers.js'

/**
 * 为商品行附加按当前用户计算的 wanted / mineWanted 与总想要数 wantedCount。
 * items.wanted 列保留仅作兼容，不再作为多用户共享的真值来源。
 */
export async function decorateItemsWithWants(rows, user) {
  if (!rows.length) {
    return []
  }
  const ids = rows.map(row => row.id)
  const placeholders = ids.map(() => '?').join(', ')
  const [counts, mineRows] = await Promise.all([
    all(`SELECT item_id, COUNT(*) AS count FROM item_wants WHERE item_id IN (${placeholders}) GROUP BY item_id`, ...ids),
    all(`SELECT item_id FROM item_wants WHERE user_id = ? AND item_id IN (${placeholders})`, user.id, ...ids),
  ])
  const countMap = new Map(counts.map(row => [Number(row.item_id), Number(row.count || 0)]))
  const mineSet = new Set(mineRows.map(row => Number(row.item_id)))
  return rows.map(row => {
    const mineWanted = mineSet.has(Number(row.id))
    return {
      ...mapItem(row),
      wanted: mineWanted,
      wantedCount: countMap.get(Number(row.id)) || 0,
      mineWanted,
      mine: row.owner_id === user.id && Boolean(row.mine),
      ownerId: Number(row.owner_id),
    }
  })
}

/** 同步兼容字段 items.wanted（是否有任意用户想要） */
export async function syncItemWantedFlag(itemId) {
  const row = await get('SELECT COUNT(*) AS count FROM item_wants WHERE item_id = ?', itemId)
  await run('UPDATE items SET wanted = ? WHERE id = ?', Number(row?.count || 0) > 0, itemId)
}
