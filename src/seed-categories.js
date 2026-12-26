import { all, run } from './db.js'
import { CARD_CATALOG } from './seed-catalog.js'

/**
 * 品类与发布表单专属字段定义。
 * 小程序发布页可按 fields 渲染动态表单；服务端保存 attrs 时按必填项校验。
 */
const MEMBERS = [...new Set(CARD_CATALOG.map(card => card.member).filter(Boolean))].sort()
const ALBUMS = [...new Set(CARD_CATALOG.map(card => card.album).filter(Boolean))].sort()

export const CATEGORIES_SEED = [
  {
    name: '小卡', icon: 'ri:image-line', sort: 1,
    fields_json: JSON.stringify([
      { key: 'member', label: '成员', type: 'select', required: true, options: MEMBERS },
      { key: 'album', label: '专辑 / 系列', type: 'select', required: false, options: ALBUMS },
      { key: 'version', label: '版本', type: 'text', required: false },
      { key: 'size_mm', label: '尺寸(mm)', type: 'text', required: false },
      { key: 'card_no', label: '编号', type: 'text', required: false },
    ]),
  },
  {
    name: '大王扇', icon: 'ri:fan-line', sort: 2,
    fields_json: JSON.stringify([
      { key: 'size', label: '扇面尺寸', type: 'text', required: false },
      { key: 'artist', label: '成员', type: 'select', required: true, options: MEMBERS },
    ]),
  },
  {
    name: '专辑', icon: 'ri:disc-3-line', sort: 3,
    fields_json: JSON.stringify([
      { key: 'artist', label: '艺人 / 组合', type: 'text', required: false },
      { key: 'album', label: '专辑名', type: 'text', required: false },
      { key: 'version', label: '版本', type: 'text', required: false },
    ]),
  },
  {
    name: 'miniteen', icon: 'ri:emoji-2-line', sort: 4,
    fields_json: JSON.stringify([
      { key: 'member', label: '角色', type: 'select', required: true, options: MEMBERS },
      { key: 'series', label: '系列', type: 'text', required: false },
    ]),
  },
  {
    name: '发光物', icon: 'ri:lightbulb-line', sort: 5,
    fields_json: JSON.stringify([
      { key: 'member', label: '成员', type: 'select', required: true, options: MEMBERS },
      { key: 'size', label: '尺寸', type: 'text', required: false },
      { key: 'battery', label: '电池规格', type: 'text', required: false },
    ]),
  },
  {
    name: '应援棒', icon: 'ri:flashlight-line', sort: 6,
    fields_json: JSON.stringify([
      { key: 'batch', label: '批次', type: 'text', required: false },
      { key: 'group', label: '组合', type: 'text', required: false },
    ]),
  },
  {
    name: '管理组周边', icon: 'ri:gift-2-line', sort: 7,
    fields_json: JSON.stringify([
      { key: 'group', label: '组合', type: 'text', required: false },
      { key: 'batch', label: '批次', type: 'text', required: false },
    ]),
  },
  {
    name: '其他', icon: 'ri:apps-2-line', sort: 8,
    fields_json: JSON.stringify([
      { key: 'note', label: '备注', type: 'text', required: false },
    ]),
  },
]

/** 幂等写入启用品类（已存在则只补充字段定义，不覆盖 sort/icon） */
export async function ensureCategories() {
  const existing = new Set((await all('SELECT name FROM categories')).map(row => row.name))
  for (const category of CATEGORIES_SEED) {
    if (!existing.has(category.name)) {
      await run(
        `INSERT INTO categories (name, icon, fields_json, sort, enabled)
         VALUES (?, ?, ?, ?, 1) ON CONFLICT (name) DO NOTHING`,
        category.name, category.icon, category.fields_json, category.sort,
      )
    }
  }
  return CATEGORIES_SEED.length
}

/** 读取启用品类（fields 已解析为数组） */
export async function getEnabledCategories() {
  const rows = await all('SELECT * FROM categories WHERE enabled = 1 ORDER BY sort ASC, name ASC')
  return rows.map(row => {
    let fields = []
    try {
      fields = JSON.parse(row.fields_json || '[]')
    }
    catch {
      fields = []
    }
    return { name: row.name, icon: row.icon, fields, sort: row.sort, enabled: true }
  })
}
