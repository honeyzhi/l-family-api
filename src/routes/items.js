import { resolveUser } from '../auth.js'
import { all, get, run } from '../db.js'
import { decorateItemsWithWants, syncItemWantedFlag } from '../item-wants.js'
import { mapItem } from '../mappers.js'
import { BadRequestError, created, fail, ok, readJson, requireFields } from '../response.js'
import { getEnabledCategories } from '../seed-categories.js'

/** 解析并校验品类专属属性 JSON（仅在前端传入 attrs 时执行必填校验，保持旧接口兼容） */
async function parseAttrs(body, cat) {
  const raw = body.attrs
  if (raw === undefined || raw === null || raw === '') {
    return '{}'
  }
  let attrs = raw
  if (typeof attrs === 'string') {
    try {
      attrs = JSON.parse(attrs)
    }
    catch {
      throw new BadRequestError('attrs 必须是合法的 JSON 对象')
    }
  }
  if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) {
    throw new BadRequestError('attrs 必须是 JSON 对象')
  }
  const categories = await getEnabledCategories()
  const category = categories.find(item => item.name === cat)
  for (const field of category?.fields || []) {
    if (field.required && !String(attrs[field.key] ?? '').trim()) {
      throw new BadRequestError(`请填写${field.label}`)
    }
  }
  return JSON.stringify(attrs)
}

/** 解析并校验关联卡池 id */
async function resolveCatalogId(body) {
  const value = body.catalog_id !== undefined ? body.catalog_id : body.catalogId
  if (value === undefined || value === null || value === '') {
    return null
  }
  const catalogId = String(value).trim()
  if (!await get('SELECT id FROM card_catalog WHERE id = ?', catalogId)) {
    throw new BadRequestError('关联卡池不存在')
  }
  return catalogId
}

export function registerItemRoutes(router) {
  // 列表：支持品类 / 关键词 / 想要 / 我的 / 可换筛选
  router.get('/api/items', async (req, res, { url }) => {
    const user = await resolveUser(req)
    const clauses = ['status = \'onsale\'']
    const params = []

    const cat = url.searchParams.get('cat')
    if (cat && cat !== '全部') {
      clauses.push('cat = ?')
      params.push(cat)
    }
    const keyword = (url.searchParams.get('keyword') || '').trim()
    if (keyword) {
      // 关键词同时匹配标题 / 品类 / 卖家名 / 发布者昵称与用户名
      clauses.push('(title LIKE ? OR cat LIKE ? OR seller LIKE ? OR owner_id IN (SELECT id FROM users WHERE lower(name) LIKE ? OR lower(username) LIKE ?))')
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword.toLowerCase()}%`, `%${keyword.toLowerCase()}%`)
    }
    if (url.searchParams.get('wanted') === '1') {
      clauses.push('id IN (SELECT item_id FROM item_wants WHERE user_id = ?)')
      params.push(user.id)
    }
    if (url.searchParams.get('mine') === '1') {
      clauses.push('owner_id = ? AND mine = true')
      params.push(user.id)
    }
    if (url.searchParams.get('swap') === '1') {
      clauses.push('swap = true')
    }

    const rows = await all(
      `SELECT * FROM items WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC`,
      ...params,
    )
    // 逛逛是公开市场：所有人可见，mine / wanted 按当前请求者计算
    ok(res, await decorateItemsWithWants(rows, user))
  })

  // 详情（软下架商品不可见）
  router.get('/api/items/:id', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const row = await get('SELECT * FROM items WHERE id = ? AND status = \'onsale\'', Number(params.id))
    if (!row) {
      return fail(res, 404, '商品不存在')
    }
    const [item] = await decorateItemsWithWants([row], user)
    ok(res, item)
  })

  // 反查商品关联的小卡图鉴状态（无关联时返回 null）
  router.get('/api/items/:id/related-card', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const item = await get('SELECT catalog_id FROM items WHERE id = ?', Number(params.id))
    if (!item) {
      return fail(res, 404, '商品不存在')
    }
    if (!item.catalog_id) {
      return ok(res, null)
    }
    const catalog = await get('SELECT * FROM card_catalog WHERE id = ?', item.catalog_id)
    if (!catalog) {
      return ok(res, null)
    }
    const card = await get(
      'SELECT state FROM archive_cards WHERE owner_id = ? AND catalog_id = ?',
      user.id,
      item.catalog_id,
    )
    const state = card?.state || 'none'
    ok(res, {
      id: catalog.id,
      catalogId: catalog.id,
      name: catalog.name,
      member: catalog.member,
      album: catalog.album,
      version: catalog.version,
      card_no: catalog.card_no,
      size_mm: catalog.size_mm,
      img: catalog.img,
      meta: catalog.meta,
      state,
      isGap: state === 'none',
    })
  })

  // 发布闲置
  router.post('/api/items', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    requireFields(body, ['title', 'cat', 'price'])

    const title = String(body.title).trim()
    const cat = String(body.cat)
    const price = Number(body.price)
    const categories = await getEnabledCategories()
    if (!categories.some(item => item.name === cat)) {
      throw new BadRequestError(`品类必须是：${categories.map(item => item.name).join(' / ')}`)
    }
    if (!Number.isFinite(price) || price < 0) {
      throw new BadRequestError('价格必须是非负数字')
    }
    const catalogId = await resolveCatalogId(body)
    const attrs = await parseAttrs(body, cat)
    const condition = String(body.condition || '').trim()
    const images = Array.isArray(body.images) ? JSON.stringify(body.images) : '[]'

    const result = await run(
      `INSERT INTO items
         (owner_id, title, cat, price, swap, shipping, seller, img, wanted, mine, status,
          catalog_id, condition, attrs, images)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, false, true, 'onsale', ?, ?, ?, ?) RETURNING id`,
      user.id,
      title,
      cat,
      Math.round(price),
      Boolean(body.swap),
      String(body.shipping || '包邮'),
      user.name,
      String(body.img || ''),
      catalogId,
      condition,
      attrs,
      images,
    )
    const row = await get('SELECT * FROM items WHERE id = ?', Number(result.lastInsertRowid))
    created(res, mapItem(row))
  })

  // 编辑自己的商品
  router.put('/api/items/:id', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const id = Number(params.id)
    const existing = await get('SELECT * FROM items WHERE id = ? AND owner_id = ?', id, user.id)
    if (!existing) {
      return fail(res, 404, '商品不存在或无权操作')
    }
    const body = await readJson(req)
    const updates = []
    const values = []
    const categories = await getEnabledCategories()

    if (body.title !== undefined) {
      const title = String(body.title).trim()
      if (!title) {
        throw new BadRequestError('商品标题不能为空')
      }
      updates.push('title = ?')
      values.push(title)
    }
    if (body.cat !== undefined) {
      const cat = String(body.cat)
      if (!categories.some(item => item.name === cat)) {
        throw new BadRequestError(`品类必须是：${categories.map(item => item.name).join(' / ')}`)
      }
      updates.push('cat = ?')
      values.push(cat)
    }
    if (body.price !== undefined) {
      const price = Number(body.price)
      if (!Number.isFinite(price) || price < 0) {
        throw new BadRequestError('价格必须是非负数字')
      }
      updates.push('price = ?')
      values.push(Math.round(price))
    }
    if (body.swap !== undefined) {
      updates.push('swap = ?')
      values.push(Boolean(body.swap))
    }
    if (body.shipping !== undefined) {
      updates.push('shipping = ?')
      values.push(String(body.shipping))
    }
    if (body.img !== undefined) {
      updates.push('img = ?')
      values.push(String(body.img))
    }
    if (body.catalog_id !== undefined || body.catalogId !== undefined) {
      updates.push('catalog_id = ?')
      values.push(await resolveCatalogId(body))
    }
    if (body.condition !== undefined) {
      updates.push('condition = ?')
      values.push(String(body.condition || '').trim())
    }
    if (body.attrs !== undefined) {
      updates.push('attrs = ?')
      values.push(await parseAttrs(body, body.cat !== undefined ? String(body.cat) : existing.cat))
    }
    if (body.images !== undefined) {
      updates.push('images = ?')
      values.push(Array.isArray(body.images) ? JSON.stringify(body.images) : '[]')
    }
    if (!updates.length) {
      throw new BadRequestError('没有需要更新的字段')
    }

    await run(`UPDATE items SET ${updates.join(', ')} WHERE id = ? AND owner_id = ?`, ...values, id, user.id)
    ok(res, mapItem(await get('SELECT * FROM items WHERE id = ?', id)))
  })

  // 软下架：仅商品所有者可操作，不再物理删除以保留历史订单关联
  router.delete('/api/items/:id', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const result = await run(
      'UPDATE items SET status = \'off\' WHERE id = ? AND owner_id = ? AND status = \'onsale\'',
      Number(params.id),
      user.id,
    )
    if (!result.changes) {
      return fail(res, 404, '商品不存在或无权操作')
    }
    ok(res, { id: Number(params.id) })
  })

  // 想要 / 取消想要：按当前用户独立记录（PATCH 仅 H5 可用，同时提供 POST 兼容小程序）
  const updateWanted = async (req, res, { params }) => {
    const user = await resolveUser(req)
    const id = Number(params.id)
    const existing = await get('SELECT * FROM items WHERE id = ? AND status = \'onsale\'', id)
    if (!existing) {
      return fail(res, 404, '商品不存在')
    }
    const body = await readJson(req)
    const hasWanted = await get('SELECT 1 AS ok FROM item_wants WHERE user_id = ? AND item_id = ?', user.id, id)
    const wanted = body.wanted === undefined ? !hasWanted : Boolean(body.wanted)
    if (wanted) {
      await run('INSERT INTO item_wants (user_id, item_id) VALUES (?, ?) ON CONFLICT DO NOTHING', user.id, id)
    }
    else {
      await run('DELETE FROM item_wants WHERE user_id = ? AND item_id = ?', user.id, id)
    }
    await syncItemWantedFlag(id)
    const [item] = await decorateItemsWithWants([await get('SELECT * FROM items WHERE id = ?', id)], user)
    ok(res, item)
  }
  router.patch('/api/items/:id/wanted', updateWanted)
  router.post('/api/items/:id/wanted', updateWanted)
}
