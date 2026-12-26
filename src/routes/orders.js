import { resolveUser } from '../auth.js'
import { all, get, run, transaction } from '../db.js'
import { mapOrder, mapReview } from '../mappers.js'
import { BadRequestError, ConflictError, created, fail, ok, readJson, requireFields } from '../response.js'

const STATUSES = ['待付款', '待发货', '待收货', '待评价', '退款中', '已完成', '已取消']

export function registerOrderRoutes(router) {
  router.get('/api/orders', async (req, res, { url }) => {
    const user = await resolveUser(req)
    const params = [user.id]
    let sql = 'SELECT * FROM orders WHERE buyer_id = ?'
    const status = url.searchParams.get('status')
    if (status && status !== '全部') {
      sql += ' AND status = ?'
      params.push(status)
    }
    sql += ' ORDER BY created_at DESC, id DESC'
    ok(res, (await all(sql, ...params)).map(mapOrder))
  })

  router.get('/api/orders/:id', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const row = await get('SELECT * FROM orders WHERE id = ? AND buyer_id = ?', params.id, user.id)
    if (!row) {
      return fail(res, 404, '订单不存在')
    }
    ok(res, mapOrder(row))
  })

  // 下单：关联商品时在同一事务内锁销售状态并写入 sold_items
  router.post('/api/orders', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const itemId = body.itemId !== undefined && body.itemId !== null && body.itemId !== ''
      ? Number(body.itemId)
      : null
    if (!itemId) {
      requireFields(body, ['title', 'price', 'seller'])
    }
    const id = `o${Date.now()}${Math.floor(Math.random() * 1000)}`

    await transaction(async () => {
      let item = null
      if (itemId) {
        item = await get('SELECT * FROM items WHERE id = ?', itemId)
        if (!item || item.status !== 'onsale') {
          throw new ConflictError('商品不存在或已售出')
        }
        const sold = await run('UPDATE items SET status = \'sold\' WHERE id = ? AND status = \'onsale\'', itemId)
        if (!sold.changes) {
          throw new ConflictError('商品不存在或已售出')
        }
        await run(
          `INSERT INTO sold_items (owner_id, title, cat, price, seller, img)
           VALUES (?, ?, ?, ?, ?, ?)`,
          item.owner_id,
          item.title,
          item.cat,
          item.price,
          item.seller,
          item.img,
        )
      }
      const price = Number(body.price ?? item?.price ?? 0)
      if (!Number.isFinite(price) || price < 0) {
        throw new BadRequestError('订单金额必须是非负数字')
      }
      await run(
        `INSERT INTO orders (id, buyer_id, item_id, title, price, status, seller, img, action)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        user.id,
        itemId,
        String(body.title ?? item?.title ?? ''),
        price,
        String(body.status || '待发货'),
        String(body.seller ?? item?.seller ?? ''),
        String(body.img ?? item?.img ?? ''),
        String(body.action || '提醒发货'),
      )
    })
    created(res, mapOrder(await get('SELECT * FROM orders WHERE id = ?', id)))
  })

  // 更新订单状态 / 操作按钮（PATCH 仅 H5 可用，同时提供 PUT 兼容小程序）
  const updateOrder = async (req, res, { params }) => {
    const user = await resolveUser(req)
    const existing = await get('SELECT * FROM orders WHERE id = ? AND buyer_id = ?', params.id, user.id)
    if (!existing) {
      return fail(res, 404, '订单不存在')
    }
    const body = await readJson(req)
    const updates = []
    const values = []

    if (body.status !== undefined) {
      const status = String(body.status)
      if (!STATUSES.includes(status)) {
        throw new BadRequestError(`订单状态必须是：${STATUSES.join(' / ')}`)
      }
      updates.push('status = ?')
      values.push(status)
    }
    if (body.action !== undefined) {
      updates.push('action = ?')
      values.push(String(body.action))
    }
    if (body.rating !== undefined) {
      const rating = Number(body.rating)
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new BadRequestError('评分必须是 1-5 的整数')
      }
      updates.push('rating = ?')
      values.push(rating)
    }
    if (body.review !== undefined) {
      updates.push('review = ?')
      values.push(String(body.review))
    }
    if (body.anonymous !== undefined) {
      updates.push('anonymous = ?')
      values.push(Boolean(body.anonymous))
    }
    if (!updates.length) {
      throw new BadRequestError('没有需要更新的字段')
    }

    await run(`UPDATE orders SET ${updates.join(', ')} WHERE id = ?`, ...values, params.id)
    ok(res, mapOrder(await get('SELECT * FROM orders WHERE id = ?', params.id)))
  }
  router.patch('/api/orders/:id', updateOrder)
  router.put('/api/orders/:id', updateOrder)

  // 评价订单：写评价 + 完成订单
  router.post('/api/orders/:id/review', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const order = await get('SELECT * FROM orders WHERE id = ? AND buyer_id = ?', params.id, user.id)
    if (!order) {
      return fail(res, 404, '订单不存在')
    }
    const body = await readJson(req)
    const rating = Number(body.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new BadRequestError('评分必须是 1-5 的整数')
    }
    const text = String(body.content ?? body.text ?? '').trim()
    const anonymous = Boolean(body.anonymous)

    await run(
      `UPDATE orders SET status = '已完成', action = '已完成', rating = ?, review = ?, anonymous = ? WHERE id = ?`,
      rating,
      text,
      anonymous,
      params.id,
    )
    const reviewRes = await run(
      `INSERT INTO reviews (user_id, order_id, rating, text, time, item, anonymous)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      user.id,
      params.id,
      rating,
      text,
      '刚刚',
      order.title,
      anonymous,
    )
    const review = await get('SELECT * FROM reviews WHERE id = ?', Number(reviewRes.lastInsertRowid))
    ok(res, {
      order: mapOrder(await get('SELECT * FROM orders WHERE id = ?', params.id)),
      review: mapReview(review),
    })
  })
}
