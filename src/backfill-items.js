import { all, run } from './db.js'
import { CARD_CATALOG } from './seed-catalog.js'

/** 根据品类构造默认动态属性 */
export function buildItemAttrs(cat, catalog) {
  const member = catalog?.member || ''
  const album = catalog?.album || cat
  if (cat === '小卡') {
    return { member, album, version: catalog?.version || '', card_no: catalog?.card_no || '', size_mm: catalog?.size_mm || '' }
  }
  if (cat === '大王扇') {
    return { size: '', artist: member }
  }
  if (cat === '发光物') {
    return { member, size: '', battery: '' }
  }
  return { note: '' }
}

/**
 * 为已有旧商品按图片匹配卡池，幂等补齐 catalog_id / attrs / condition。
 * 空库种子插入时已带这些字段；这里服务已有数据的库（如线上 Postgres）。
 */
export async function backfillItemAttributes() {
  const catalogByImg = new Map(CARD_CATALOG.map(card => [card.img, card]))
  const rows = await all(
    `SELECT id, cat, img, attrs, condition FROM items
     WHERE catalog_id IS NULL OR attrs IS NULL OR attrs = '{}'`,
  )
  for (const row of rows) {
    const catalog = catalogByImg.get(row.img)
    let attrs = {}
    try {
      attrs = JSON.parse(row.attrs || '{}')
    }
    catch {
      attrs = {}
    }
    if (!Object.keys(attrs).length) {
      attrs = buildItemAttrs(row.cat, catalog)
    }
    await run(
      `UPDATE items SET catalog_id = COALESCE(catalog_id, ?), attrs = ?, condition = ? WHERE id = ?`,
      catalog?.id || null,
      JSON.stringify(attrs),
      row.condition || '几乎全新',
      row.id,
    )
  }
  return rows.length
}
