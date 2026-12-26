/**
 * 管理后台业务接口：直接读写 L-FAMILY 小程序真实业务表。
 * 所有接口均经 requireAdmin 校验登录态与菜单/按钮权限。
 */
import { requireAdmin } from '../admin/auth.js'
import { writeAuditLog } from '../admin/audit.js'
import { all, get, run } from '../db.js'
import { mapArchiveCard, mapItem, mapMessage, mapOrder, mapPost, mapReview, mapThread } from '../mappers.js'
import { created, fail, ok, readJson } from '../response.js'
import { getEnabledCategories } from '../seed-categories.js'

const ITEM_STATUS = ['onsale', 'off', 'sold']
const ORDER_STATUSES = ['待付款', '待发货', '待收货', '待评价', '退款中', '已完成', '已取消']
const CARD_STATES = ['owned', 'wanted', 'duplicate', 'none']
const REPORT_STATUSES = ['pending', 'approved', 'rejected']

function paging(url, defaultSize = 20) {
  const current = Math.max(1, Number.parseInt(url.searchParams.get('current') || '1', 10) || 1)
  const size = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('size') || String(defaultSize), 10) || defaultSize))
  return { current, size, offset: (current - 1) * size }
}

function likeParam(value) {
  return `%${String(value || '').trim()}%`
}

async function requirePage(req, res, page, button) {
  return requireAdmin(req, res, button ? { page, button: [page, button] } : { page })
}

export function registerAdminBusinessRoutes(router) {
  /* ==================== 小程序用户 ==================== */
  router.get('/api/admin/app-users', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'AppUsers')) return
    const { current, size, offset } = paging(url)
    const keyword = (url.searchParams.get('keyword') || '').trim()
    const where = keyword ? 'WHERE username LIKE ? OR name LIKE ? OR email LIKE ? OR phone LIKE ?' : ''
    const params = keyword ? [likeParam(keyword), likeParam(keyword), likeParam(keyword), likeParam(keyword)] : []

    const total = Number((await get(`SELECT COUNT(*) AS count FROM users ${where}`, ...params))?.count || 0)
    const rows = await all(
      `SELECT * FROM users ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    const records = await Promise.all(rows.map(async (row) => {
      const counts = await Promise.all([
        get('SELECT COUNT(*) AS count FROM items WHERE owner_id = ?', row.id),
        get('SELECT COUNT(*) AS count FROM orders WHERE buyer_id = ?', row.id),
        get('SELECT COUNT(*) AS count FROM archive_cards WHERE owner_id = ?', row.id),
        get('SELECT COUNT(*) AS count FROM posts WHERE user_id = ?', row.id),
        get('SELECT COUNT(*) AS count FROM reviews WHERE user_id = ?', row.id),
      ])
      return {
        id: Number(row.id),
        userName: row.username,
        nickName: row.name,
        bio: row.bio || '',
        avatar: row.avatar || '',
        phone: row.phone || '',
        email: row.email || '',
        createTime: row.created_at,
        itemCount: Number(counts[0]?.count || 0),
        orderCount: Number(counts[1]?.count || 0),
        archiveCount: Number(counts[2]?.count || 0),
        postCount: Number(counts[3]?.count || 0),
        reviewCount: Number(counts[4]?.count || 0),
      }
    }))
    ok(res, { records, current, size, total })
  })

  /* ==================== 商品 ==================== */
  router.get('/api/admin/items', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Items')) return
    const { current, size, offset } = paging(url)
    const clauses = []
    const params = []
    const cat = (url.searchParams.get('cat') || '').trim()
    const status = (url.searchParams.get('status') || '').trim()
    const keyword = (url.searchParams.get('keyword') || '').trim()
    const ownerId = Number(url.searchParams.get('ownerId') || 0)

    if (cat && cat !== '全部') {
      clauses.push('i.cat = ?')
      params.push(cat)
    }
    if (status && status !== '全部') {
      clauses.push('i.status = ?')
      params.push(status)
    }
    if (ownerId > 0) {
      clauses.push('i.owner_id = ?')
      params.push(ownerId)
    }
    if (keyword) {
      clauses.push('(i.title LIKE ? OR i.cat LIKE ? OR i.seller LIKE ? OR u.name LIKE ?)')
      params.push(likeParam(keyword), likeParam(keyword), likeParam(keyword), likeParam(keyword))
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const total = Number((await get(
      `SELECT COUNT(*) AS count FROM items i LEFT JOIN users u ON u.id = i.owner_id ${where}`,
      ...params,
    ))?.count || 0)
    const rows = await all(
      `SELECT i.*, u.username AS "ownerUserName", u.name AS "ownerName", u.email AS "ownerEmail"
       FROM items i LEFT JOIN users u ON u.id = i.owner_id
       ${where} ORDER BY i.created_at DESC, i.id DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    ok(res, {
      records: rows.map(row => ({
        ...mapItem(row),
        status: row.status,
        mine: Boolean(row.mine),
        ownerId: Number(row.owner_id),
        ownerName: row.ownerName || row.seller || '',
        ownerUserName: row.ownerUserName || '',
        ownerEmail: row.ownerEmail || '',
        createTime: row.created_at,
      })),
      current, size, total,
    })
  })

  // 后台新增商品（可直接创建带 catalog_id / attrs 的商品）
  router.post('/api/admin/items', async (req, res) => {
    const auth = await requireAdmin(req, res, { page: 'Items', button: ['Items', 'edit'] })
    if (!auth) return
    const body = await readJson(req)
    const title = String(body.title || '').trim()
    const cat = String(body.cat || '')
    const price = Number(body.price ?? 0)
    const categories = await getEnabledCategories()
    if (!title) return fail(res, 400, '商品标题不能为空')
    if (!categories.some(item => item.name === cat)) {
      return fail(res, 400, `品类必须是：${categories.map(item => item.name).join(' / ')}`)
    }
    if (!Number.isFinite(price) || price < 0) return fail(res, 400, '价格必须是非负数字')
    const ownerId = Number(body.ownerId || 1)
    const owner = await get('SELECT * FROM users WHERE id = ?', ownerId)
    if (!owner) return fail(res, 404, '所属小程序用户不存在')
    const catalogId = body.catalogId || body.catalog_id || null
    if (catalogId && !await get('SELECT id FROM card_catalog WHERE id = ?', catalogId)) {
      return fail(res, 400, '关联卡池不存在')
    }
    const attrs = body.attrs && typeof body.attrs === 'object' && !Array.isArray(body.attrs) ? body.attrs : {}
    const images = Array.isArray(body.images) ? body.images : []
    const result = await run(
      `INSERT INTO items
         (owner_id, title, cat, price, swap, shipping, seller, img, wanted, mine, status,
          catalog_id, condition, attrs, images, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, false, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      owner.id, title, cat, Math.round(price), Boolean(body.swap),
      String(body.shipping || '包邮'), owner.name, String(body.img || ''),
      Boolean(body.mine), String(body.status || 'onsale'), catalogId,
      String(body.condition || ''), JSON.stringify(attrs), JSON.stringify(images),
      new Date().toISOString(),
    )
    const id = Number(result.lastInsertRowid)
    await writeAuditLog(auth, '创建商品', `items:${id}`, title)
    created(res, mapItem(await get('SELECT * FROM items WHERE id = ?', id)))
  })

  router.put('/api/admin/items/:id', async (req, res, { params }) => {
    if (!await requirePage(req, res, 'Items', 'edit')) return
    const id = Number(params.id)
    const existing = await get('SELECT * FROM items WHERE id = ?', id)
    if (!existing) return fail(res, 404, '商品不存在')

    const body = await readJson(req)
    const updates = []
    const values = []
    if (body.title !== undefined) {
      const title = String(body.title).trim()
      if (!title) return fail(res, 400, '商品标题不能为空')
      updates.push('title = ?')
      values.push(title)
    }
    if (body.cat !== undefined) {
      const categories = await getEnabledCategories()
      if (!categories.some(item => item.name === String(body.cat))) {
        return fail(res, 400, `品类必须是：${categories.map(item => item.name).join(' / ')}`)
      }
      updates.push('cat = ?')
      values.push(String(body.cat))
    }
    if (body.price !== undefined) {
      const price = Number(body.price)
      if (!Number.isFinite(price) || price < 0) return fail(res, 400, '价格必须是非负数字')
      updates.push('price = ?')
      values.push(Math.round(price))
    }
    if (body.shipping !== undefined) {
      updates.push('shipping = ?')
      values.push(String(body.shipping))
    }
    if (body.img !== undefined) {
      updates.push('img = ?')
      values.push(String(body.img))
    }
    if (body.swap !== undefined) {
      updates.push('swap = ?')
      values.push(Boolean(body.swap))
    }
    if (body.wanted !== undefined) {
      updates.push('wanted = ?')
      values.push(Boolean(body.wanted))
    }
    if (body.status !== undefined) {
      if (!ITEM_STATUS.includes(String(body.status))) return fail(res, 400, '商品状态不正确')
      updates.push('status = ?')
      values.push(String(body.status))
    }
    if (!updates.length) return fail(res, 400, '没有需要更新的字段')
    await run(`UPDATE items SET ${updates.join(', ')} WHERE id = ?`, ...values, id)
    ok(res, mapItem(await get('SELECT * FROM items WHERE id = ?', id)))
  })

  router.delete('/api/admin/items/:id', async (req, res, { params }) => {
    if (!await requirePage(req, res, 'Items', 'delete')) return
    const result = await run('DELETE FROM items WHERE id = ?', Number(params.id))
    if (!result.changes) return fail(res, 404, '商品不存在')
    ok(res, { id: Number(params.id) })
  })

  /* ==================== 订单 ==================== */
  router.get('/api/admin/orders', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Orders')) return
    const { current, size, offset } = paging(url)
    const clauses = []
    const params = []
    const status = (url.searchParams.get('status') || '').trim()
    const keyword = (url.searchParams.get('keyword') || '').trim()
    if (status && status !== '全部') {
      clauses.push('o.status = ?')
      params.push(status)
    }
    if (keyword) {
      clauses.push('(o.id LIKE ? OR o.title LIKE ? OR o.seller LIKE ? OR u.name LIKE ?)')
      params.push(likeParam(keyword), likeParam(keyword), likeParam(keyword), likeParam(keyword))
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const total = Number((await get(
      `SELECT COUNT(*) AS count FROM orders o LEFT JOIN users u ON u.id = o.buyer_id ${where}`,
      ...params,
    ))?.count || 0)
    const rows = await all(
      `SELECT o.*, u.username AS "buyerUserName", u.name AS "buyerName", u.email AS "buyerEmail"
       FROM orders o LEFT JOIN users u ON u.id = o.buyer_id
       ${where} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    ok(res, {
      records: rows.map(row => ({
        ...mapOrder(row),
        buyerId: Number(row.buyer_id),
        buyerName: row.buyerName || '',
        buyerUserName: row.buyerUserName || '',
        buyerEmail: row.buyerEmail || '',
        createTime: row.created_at,
      })),
      current, size, total,
    })
  })

  router.put('/api/admin/orders/:id', async (req, res, { params }) => {
    if (!await requirePage(req, res, 'Orders', 'edit')) return
    const existing = await get('SELECT * FROM orders WHERE id = ?', params.id)
    if (!existing) return fail(res, 404, '订单不存在')
    const body = await readJson(req)
    const updates = []
    const values = []
    if (body.status !== undefined) {
      if (!ORDER_STATUSES.includes(String(body.status))) return fail(res, 400, '订单状态不正确')
      updates.push('status = ?')
      values.push(String(body.status))
    }
    if (body.action !== undefined) {
      updates.push('action = ?')
      values.push(String(body.action))
    }
    if (body.rating !== undefined) {
      const rating = Number(body.rating)
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail(res, 400, '评分必须是 1-5 的整数')
      updates.push('rating = ?')
      values.push(rating)
    }
    if (body.review !== undefined) {
      updates.push('review = ?')
      values.push(String(body.review))
    }
    if (!updates.length) return fail(res, 400, '没有需要更新的字段')
    await run(`UPDATE orders SET ${updates.join(', ')} WHERE id = ?`, ...values, params.id)
    ok(res, mapOrder(await get('SELECT * FROM orders WHERE id = ?', params.id)))
  })

  router.delete('/api/admin/orders/:id', async (req, res, { params }) => {
    if (!await requirePage(req, res, 'Orders', 'edit')) return
    const result = await run('DELETE FROM orders WHERE id = ?', params.id)
    if (!result.changes) return fail(res, 404, '订单不存在')
    ok(res, { id: params.id })
  })

  /* ==================== 小卡图鉴 ==================== */
  router.get('/api/admin/archive-cards', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Archive')) return
    const { current, size, offset } = paging(url, 24)
    const clauses = []
    const params = []
    const member = (url.searchParams.get('member') || '').trim()
    const album = (url.searchParams.get('album') || '').trim()
    const state = (url.searchParams.get('state') || '').trim()
    const keyword = (url.searchParams.get('keyword') || '').trim()
    if (member && member !== '全部') {
      clauses.push('a.member = ?')
      params.push(member)
    }
    if (album && album !== '全部') {
      clauses.push('a.album = ?')
      params.push(album)
    }
    if (state && state !== '全部') {
      clauses.push('a.state = ?')
      params.push(state)
    }
    if (keyword) {
      clauses.push('(a.name LIKE ? OR a.member LIKE ? OR a.album LIKE ? OR a.meta LIKE ?)')
      params.push(likeParam(keyword), likeParam(keyword), likeParam(keyword), likeParam(keyword))
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const total = Number((await get(`SELECT COUNT(*) AS count FROM archive_cards a ${where}`, ...params))?.count || 0)
    const rows = await all(
      `SELECT a.*, u.username AS "ownerUserName", u.name AS "ownerName"
       FROM archive_cards a LEFT JOIN users u ON u.id = a.owner_id
       ${where} ORDER BY a.created_at DESC, a.id ASC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    ok(res, {
      records: rows.map(row => ({
        ...mapArchiveCard(row),
        ownerName: row.ownerName || '',
        ownerUserName: row.ownerUserName || '',
        createTime: row.created_at,
      })),
      current, size, total,
    })
  })

  // 后台新增图鉴卡（可由卡池关联，也可自定义卡面）
  router.post('/api/admin/archive-cards', async (req, res) => {
    const auth = await requireAdmin(req, res, { page: 'Archive', button: ['Archive', 'edit'] })
    if (!auth) return
    const body = await readJson(req)
    const catalogId = String(body.catalogId || body.catalog_id || '').trim()
    const ownerId = Number(body.ownerId || 1)
    const owner = await get('SELECT * FROM users WHERE id = ?', ownerId)
    if (!owner) return fail(res, 404, '所属小程序用户不存在')
    const catalog = catalogId ? await get('SELECT * FROM card_catalog WHERE id = ?', catalogId) : null
    const name = String(body.name || catalog?.name || '').trim()
    const member = String(body.member || catalog?.member || '').trim()
    const album = String(body.album || catalog?.album || '').trim()
    if (!name || !member || !album) {
      return fail(res, 400, 'name / member / album 不能为空')
    }
    const state = String(body.state || 'none')
    if (!CARD_STATES.includes(state)) return fail(res, 400, '收藏状态不正确')
    const id = String(body.id || (catalog ? `${owner.id}_${catalog.id}` : `custom_${Date.now()}`))
    if (await get('SELECT id FROM archive_cards WHERE id = ?', id)) {
      return fail(res, 409, '该用户的图鉴卡已存在')
    }
    await run(
      `INSERT INTO archive_cards (id, owner_id, catalog_id, name, member, album, meta, img, state, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, owner.id, catalog?.id || null, name, member, album,
      String(body.meta || catalog?.meta || ''), String(body.img || catalog?.img || ''),
      state, new Date().toISOString(),
    )
    await writeAuditLog(auth, '新增图鉴卡', `archive_cards:${id}`, name)
    created(res, mapArchiveCard(await get('SELECT * FROM archive_cards WHERE id = ?', id)))
  })

  router.put('/api/admin/archive-cards/:id/state', async (req, res, { params }) => {
    if (!await requirePage(req, res, 'Archive', 'edit')) return
    const body = await readJson(req)
    const state = String(body.state || '')
    if (!CARD_STATES.includes(state)) return fail(res, 400, '收藏状态不正确')
    const result = await run('UPDATE archive_cards SET state = ? WHERE id = ?', state, params.id)
    if (!result.changes) return fail(res, 404, '图鉴卡不存在')
    ok(res, mapArchiveCard(await get('SELECT * FROM archive_cards WHERE id = ?', params.id)))
  })

  /* ==================== 动态与评价 ==================== */
  router.get('/api/admin/posts', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Content')) return
    const { current, size, offset } = paging(url)
    const keyword = (url.searchParams.get('keyword') || '').trim()
    const where = keyword ? 'WHERE p.text LIKE ? OR u.name LIKE ?' : ''
    const params = keyword ? [likeParam(keyword), likeParam(keyword)] : []
    const total = Number((await get(
      `SELECT COUNT(*) AS count FROM posts p LEFT JOIN users u ON u.id = p.user_id ${where}`,
      ...params,
    ))?.count || 0)
    const rows = await all(
      `SELECT p.*, u.username AS "userName", u.name AS "nickName"
       FROM posts p LEFT JOIN users u ON u.id = p.user_id
       ${where} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    ok(res, {
      records: rows.map(row => ({ ...mapPost(row), userName: row.userName || '', nickName: row.nickName || '', createTime: row.created_at })),
      current, size, total,
    })
  })

  router.delete('/api/admin/posts/:id', async (req, res, { params }) => {
    if (!await requirePage(req, res, 'Content', 'delete')) return
    const result = await run('DELETE FROM posts WHERE id = ?', Number(params.id))
    if (!result.changes) return fail(res, 404, '动态不存在')
    ok(res, { id: Number(params.id) })
  })

  router.get('/api/admin/reviews', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Content')) return
    const { current, size, offset } = paging(url)
    const clauses = []
    const params = []
    const keyword = (url.searchParams.get('keyword') || '').trim()
    const rating = Number(url.searchParams.get('rating') || 0)
    if (rating > 0) {
      clauses.push('r.rating = ?')
      params.push(rating)
    }
    if (keyword) {
      clauses.push('(r.text LIKE ? OR r.item LIKE ? OR u.name LIKE ?)')
      params.push(likeParam(keyword), likeParam(keyword), likeParam(keyword))
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const total = Number((await get(
      `SELECT COUNT(*) AS count FROM reviews r LEFT JOIN users u ON u.id = r.user_id ${where}`,
      ...params,
    ))?.count || 0)
    const rows = await all(
      `SELECT r.*, u.username AS "userName", u.name AS "nickName"
       FROM reviews r LEFT JOIN users u ON u.id = r.user_id
       ${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    ok(res, {
      records: rows.map(row => ({ ...mapReview(row), userName: row.userName || '', nickName: row.nickName || '', createTime: row.created_at })),
      current, size, total,
    })
  })

  router.delete('/api/admin/reviews/:id', async (req, res, { params }) => {
    if (!await requirePage(req, res, 'Content', 'delete')) return
    const result = await run('DELETE FROM reviews WHERE id = ?', Number(params.id))
    if (!result.changes) return fail(res, 404, '评价不存在')
    ok(res, { id: Number(params.id) })
  })

  /* ==================== 聊天会话 ==================== */
  router.get('/api/admin/chats', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Messages')) return
    const { current, size, offset } = paging(url)
    const seller = (url.searchParams.get('seller') || '').trim()
    const where = seller ? 'WHERE t.seller LIKE ?' : ''
    const params = seller ? [likeParam(seller)] : []
    const total = Number((await get(`SELECT COUNT(*) AS count FROM chat_threads t ${where}`, ...params))?.count || 0)
    const threads = await all(
      `SELECT t.*, u.username AS "userName", u.name AS "nickName"
       FROM chat_threads t LEFT JOIN users u ON u.id = t.user_id
       ${where} ORDER BY t.created_at DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    const records = await Promise.all(threads.map(async (row) => {
      const messages = await all(
        'SELECT * FROM chat_messages WHERE user_id = ? AND seller = ? ORDER BY created_at ASC, id ASC',
        row.user_id, row.seller,
      )
      return {
        ...mapThread(row),
        userId: Number(row.user_id),
        userName: row.userName || '',
        nickName: row.nickName || '',
        messageCount: messages.length,
        messages: messages.map(mapMessage),
      }
    }))
    ok(res, { records, current, size, total })
  })

  /* ==================== 操作日志与导出 ==================== */
  router.get('/api/admin/audit-logs', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'System')) return
    const { current, size, offset } = paging(url)
    const keyword = (url.searchParams.get('keyword') || '').trim()
    const where = keyword ? 'WHERE admin_name LIKE ? OR action LIKE ? OR target LIKE ?' : ''
    const params = keyword ? [likeParam(keyword), likeParam(keyword), likeParam(keyword)] : []
    const total = Number((await get(`SELECT COUNT(*) AS count FROM admin_audit_logs ${where}`, ...params))?.count || 0)
    const records = await all(
      `SELECT * FROM admin_audit_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    ok(res, { records, current, size, total })
  })

  router.get('/api/admin/export/items.csv', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Items')) return
    const rows = await all('SELECT * FROM items ORDER BY id ASC')
    const cell = value => `"${String(value ?? '').replace(/"/g, '""')}"`
    const header = ['id', 'title', 'cat', 'price', 'swap', 'shipping', 'seller', 'status', 'catalog_id', 'condition', 'attrs', 'created_at']
    const lines = [header.join(',')]
    for (const row of rows) {
      lines.push(header.map(key => cell(row[key])).join(','))
    }
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="l-family-items.csv"',
    })
    // BOM 保证 Excel 正确识别中文
    res.end(`\uFEFF${lines.join('\r\n')}\r\n`)
  })

  /* ==================== 举报内容审核 ==================== */
  router.get('/api/admin/reports', async (req, res, { url }) => {
    if (!await requirePage(req, res, 'Reports')) return
    const { current, size, offset } = paging(url)
    const status = (url.searchParams.get('status') || '').trim()
    const where = status && status !== '全部' ? 'WHERE r.status = ?' : ''
    const params = status && status !== '全部' ? [status] : []
    const total = Number((await get(`SELECT COUNT(*) AS count FROM reports r ${where}`, ...params))?.count || 0)
    const rows = await all(
      `SELECT r.*, u.username AS "reporterUserName", u.name AS "reporterName"
       FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
       ${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`,
      ...params, size, offset,
    )
    ok(res, {
      records: rows.map(row => ({
        id: Number(row.id),
        targetType: row.target_type,
        targetId: row.target_id,
        reason: row.reason,
        reporterId: row.reporter_id ? Number(row.reporter_id) : null,
        reporterName: row.reporterName || '',
        reporterUserName: row.reporterUserName || '',
        status: row.status,
        handledBy: row.handled_by ? Number(row.handled_by) : null,
        handledAt: row.handled_at || '',
        createTime: row.created_at,
      })),
      current, size, total,
    })
  })

  router.put('/api/admin/reports/:id', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'Reports', button: ['Reports', 'edit'] })
    if (!auth) return
    const body = await readJson(req)
    const status = String(body.status || '')
    if (!REPORT_STATUSES.includes(status)) return fail(res, 400, '审核状态不正确')
    const result = await run(
      'UPDATE reports SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?',
      status,
      auth.admin.id,
      new Date().toISOString(),
      Number(params.id),
    )
    if (!result.changes) return fail(res, 404, '举报记录不存在')
    await writeAuditLog(auth, '审核举报', `reports:${params.id}`, status)
    ok(res, await get('SELECT * FROM reports WHERE id = ?', Number(params.id)))
  })
}
