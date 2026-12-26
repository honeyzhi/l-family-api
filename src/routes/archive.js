import { resolveUser } from '../auth.js'
import { all, get, run } from '../db.js'
import { mapArchiveCard } from '../mappers.js'
import { BadRequestError, fail, ok, readJson } from '../response.js'

const STATES = ['owned', 'wanted', 'duplicate', 'none']

/** 把分组统计行转成统一进度结构 */
function progressOf(row) {
  const total = Number(row.total || 0)
  const owned = Number(row.owned || 0)
  return {
    total,
    owned,
    wanted: Number(row.wanted || 0),
    duplicate: Number(row.duplicate || 0),
    none: Number(row.none || 0),
    rate: total ? Number((owned / total).toFixed(4)) : 0,
  }
}

export function registerArchiveRoutes(router) {
  // 图鉴进度统计：按专辑或成员分组，同时返回总体进度
  router.get('/api/archive/stats', async (req, res, { url }) => {
    const user = await resolveUser(req)
    const group = url.searchParams.get('group') === 'member' ? 'member' : 'album'
    const rows = await all(
      `SELECT ${group} AS name,
              COUNT(*) AS total,
              SUM(CASE WHEN state = 'owned' THEN 1 ELSE 0 END) AS owned,
              SUM(CASE WHEN state = 'wanted' THEN 1 ELSE 0 END) AS wanted,
              SUM(CASE WHEN state = 'duplicate' THEN 1 ELSE 0 END) AS duplicate,
              SUM(CASE WHEN state = 'none' THEN 1 ELSE 0 END) AS none
       FROM archive_cards
       WHERE owner_id = ?
       GROUP BY ${group}
       ORDER BY total DESC, name ASC`,
      user.id,
    )
    const groups = rows.map(row => ({ name: row.name || '', ...progressOf(row) }))
    const overall = progressOf({
      total: groups.reduce((sum, item) => sum + item.total, 0),
      owned: groups.reduce((sum, item) => sum + item.owned, 0),
      wanted: groups.reduce((sum, item) => sum + item.wanted, 0),
      duplicate: groups.reduce((sum, item) => sum + item.duplicate, 0),
      none: groups.reduce((sum, item) => sum + item.none, 0),
    })
    ok(res, { group, ...overall, overall, groups })
  })

  router.get('/api/archive-cards', async (req, res, { url }) => {
    const user = await resolveUser(req)
    const clauses = ['owner_id = ?']
    const params = [user.id]
    const member = url.searchParams.get('member')
    if (member) {
      clauses.push('member = ?')
      params.push(member)
    }
    const album = url.searchParams.get('album')
    if (album) {
      clauses.push('album = ?')
      params.push(album)
    }
    const state = url.searchParams.get('state')
    if (state) {
      clauses.push('state = ?')
      params.push(state)
    }
    const rows = await all(
      `SELECT * FROM archive_cards WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC`,
      ...params,
    )
    ok(res, rows.map(mapArchiveCard))
  })

  const updateState = async (req, res, { params }) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const state = String(body.state || '')
    if (!STATES.includes(state)) {
      throw new BadRequestError(`状态必须是：${STATES.join(' / ')}`)
    }
    const result = await run(
      'UPDATE archive_cards SET state = ? WHERE id = ? AND owner_id = ?',
      state,
      params.id,
      user.id,
    )
    if (!result.changes) {
      return fail(res, 404, '卡面不存在')
    }
    ok(res, mapArchiveCard(await get('SELECT * FROM archive_cards WHERE id = ?', params.id)))
  }
  router.patch('/api/archive-cards/:id/state', updateState)
  router.post('/api/archive-cards/:id/state', updateState)

  // 把重复卡生成出物草稿（不直接发布，供发布页预填）
  router.post('/api/archive-cards/:id/to-item', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const card = await get('SELECT * FROM archive_cards WHERE id = ? AND owner_id = ?', params.id, user.id)
    if (!card) {
      return fail(res, 404, '卡面不存在')
    }
    if (card.state !== 'duplicate') {
      return fail(res, 409, '只有标记为重复的卡才能生成出物草稿')
    }
    const catalog = await get('SELECT * FROM card_catalog WHERE id = ?', card.catalog_id || card.id)
    const source = catalog || card
    const catalogId = catalog ? catalog.id : null
    ok(res, {
      title: [source.name, source.member, source.album].filter(Boolean).join(' '),
      cat: source.album || '小卡',
      price: 0,
      swap: false,
      shipping: '包邮',
      img: source.img || '',
      catalog_id: catalogId,
      catalogId,
      member: source.member || '',
      album: source.album || '',
      version: source.version || '',
      card_no: source.card_no || '',
      size_mm: source.size_mm || '',
      condition: '',
      attrs: {
        member: source.member || '',
        album: source.album || '',
        version: source.version || '',
        card_no: source.card_no || '',
        size_mm: source.size_mm || '',
      },
    }, '已生成出物草稿，请确认后发布')
  })
}
