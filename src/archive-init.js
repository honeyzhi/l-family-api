import { all, run, transaction } from './db.js'
import { ensureCardCatalog } from './seed-catalog.js'

/**
 * 为新注册用户按共享卡池幂等初始化个人图鉴状态（state 默认 none）。
 * - 新行 id 使用 `${userId}_${catalogId}` 稳定规则，避免跨用户主键冲突
 * - 兼容旧库里已存在的 `k001` 格式个人卡：回填 catalog_id，不重复插入
 * - 注册成功时调用一次；登录时再兜底调用，保证任何账号登录后图鉴完整
 */
export async function ensureUserArchiveCards(userId) {
  await ensureCardCatalog()
  return transaction(async () => {
    const catalog = await all('SELECT * FROM card_catalog ORDER BY id ASC')
    // 旧格式个人卡（id 即卡池 id）批量回填 catalog_id，避免逐条 UPDATE 拖慢启动
    await run(
      `UPDATE archive_cards SET catalog_id = id
       WHERE owner_id = ? AND catalog_id IS NULL
         AND id IN (SELECT id FROM card_catalog)`,
      userId,
    )
    const existingRows = await all('SELECT catalog_id FROM archive_cards WHERE owner_id = ?', userId)
    const existingCatalogIds = new Set(existingRows.map(row => row.catalog_id).filter(Boolean))

    const missing = catalog.filter(card => !existingCatalogIds.has(card.id))
    const now = new Date().toISOString()
    const chunkSize = 80
    for (let index = 0; index < missing.length; index += chunkSize) {
      const chunk = missing.slice(index, index + chunkSize)
      const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
      const params = chunk.flatMap(card => [
        `${userId}_${card.id}`,
        userId,
        card.id,
        card.name,
        card.member,
        card.album,
        card.meta,
        card.img,
        'none',
        now,
      ])
      await run(
        `INSERT INTO archive_cards
           (id, owner_id, catalog_id, name, member, album, meta, img, state, created_at)
         VALUES ${placeholders}
         ON CONFLICT (id) DO NOTHING`,
        ...params,
      )
    }
    return missing.length
  })
}
