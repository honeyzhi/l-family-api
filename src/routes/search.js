import { resolveUser } from '../auth.js'
import { all, run } from '../db.js'
import { BadRequestError, ok, readJson } from '../response.js'

async function listHistory(userId) {
  const rows = await all(
    'SELECT keyword FROM search_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 10',
    userId,
  )
  return rows.map(row => row.keyword)
}

export function registerSearchRoutes(router) {
  router.get('/api/search-history', async (req, res) => {
    const user = await resolveUser(req)
    ok(res, await listHistory(user.id))
  })

  // 记录搜索词：去重置顶，最多保留 10 条
  router.post('/api/search-history', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const keyword = String(body.keyword || '').trim()
    if (!keyword) {
      throw new BadRequestError('搜索词不能为空')
    }
    await run('DELETE FROM search_history WHERE user_id = ? AND keyword = ?', user.id, keyword)
    await run(
      'INSERT INTO search_history (user_id, keyword, created_at) VALUES (?, ?, ?)',
      user.id,
      keyword,
      Date.now(),
    )
    await run(
      `DELETE FROM search_history WHERE user_id = ? AND id NOT IN (
         SELECT id FROM search_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 10
       )`,
      user.id,
      user.id,
    )
    ok(res, await listHistory(user.id))
  })

  router.delete('/api/search-history', async (req, res) => {
    const user = await resolveUser(req)
    await run('DELETE FROM search_history WHERE user_id = ?', user.id)
    ok(res, [])
  })

  // 浏览记录
  router.get('/api/browse-history', async (req, res) => {
    const user = await resolveUser(req)
    const rows = await all(
      'SELECT item_id FROM browse_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 50',
      user.id,
    )
    ok(res, rows.map(row => row.item_id))
  })

  router.post('/api/browse-history', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const itemId = Number(body.itemId)
    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new BadRequestError('itemId 不合法')
    }
    await run(
      `INSERT INTO browse_history (user_id, item_id, viewed_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id, item_id) DO UPDATE SET viewed_at = excluded.viewed_at`,
      user.id,
      itemId,
      Date.now(),
    )
    const rows = await all(
      'SELECT item_id FROM browse_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 50',
      user.id,
    )
    ok(res, rows.map(row => row.item_id))
  })
}
