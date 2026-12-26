import { all, run } from './db.js'
import { COLLECTION_CARDS } from './seed-collection.js'

/**
 * 全站共享卡池种子：从收藏实拍清单导入，重复卡（同 id 或同图同信息）只保留一份。
 * 原始清单没有版本 / 编号 / 尺寸信息，这些字段留空，供后续运营补充。
 */
export const CARD_CATALOG = (() => {
  const seenIds = new Set()
  const seenSignatures = new Set()
  const cards = []
  for (const card of COLLECTION_CARDS) {
    const id = String(card.id || '').trim()
    if (!id || seenIds.has(id)) {
      continue
    }
    const signature = [card.name, card.member, card.album, card.img].join('|')
    if (seenSignatures.has(signature)) {
      continue
    }
    seenIds.add(id)
    seenSignatures.add(signature)
    cards.push({
      id,
      name: String(card.name || ''),
      member: String(card.member || ''),
      album: String(card.album || ''),
      version: String(card.version || ''),
      card_no: String(card.card_no || ''),
      size_mm: String(card.size_mm || ''),
      img: String(card.img || ''),
      meta: String(card.meta || ''),
    })
  }
  return cards
})()

/** 幂等写入卡池（已存在的 card id 跳过，不覆盖运营补充的字段） */
export async function ensureCardCatalog() {
  const existing = new Set((await all('SELECT id FROM card_catalog')).map(row => row.id))
  const pending = CARD_CATALOG.filter(card => !existing.has(card.id))
  const now = new Date().toISOString()
  const chunkSize = 80

  for (let index = 0; index < pending.length; index += chunkSize) {
    const chunk = pending.slice(index, index + chunkSize)
    const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')
    const params = chunk.flatMap(card => [
      card.id, card.name, card.member, card.album, card.version,
      card.card_no, card.size_mm, card.img, card.meta, now,
    ])
    await run(
      `INSERT INTO card_catalog
         (id, name, member, album, version, card_no, size_mm, img, meta, created_at)
       VALUES ${placeholders}
       ON CONFLICT (id) DO NOTHING`,
      ...params,
    )
  }
  return pending.length
}
