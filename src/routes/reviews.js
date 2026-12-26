import { resolveUser } from '../auth.js'
import { all, get, run } from '../db.js'
import { mapReview } from '../mappers.js'
import { BadRequestError, created, ok, readJson } from '../response.js'

export function registerReviewRoutes(router) {
  router.get('/api/reviews', async (req, res) => {
    const user = await resolveUser(req)
    ok(res, (await all('SELECT * FROM reviews WHERE user_id = ? ORDER BY id ASC', user.id)).map(mapReview))
  })

  router.post('/api/reviews', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const rating = Number(body.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new BadRequestError('评分必须是 1-5 的整数')
    }
    const result = await run(
      `INSERT INTO reviews (user_id, order_id, rating, text, time, item, anonymous)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      user.id,
      body.orderId ?? null,
      rating,
      String(body.text || '').trim(),
      '刚刚',
      String(body.item || ''),
      Boolean(body.anonymous),
    )
    created(res, mapReview(await get('SELECT * FROM reviews WHERE id = ?', Number(result.lastInsertRowid))))
  })
}
