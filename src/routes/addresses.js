import { resolveUser } from '../auth.js'
import { all, get, run } from '../db.js'
import { mapAddress } from '../mappers.js'
import { BadRequestError, created, fail, ok, readJson } from '../response.js'

function validateAddress(body) {
  const name = String(body.name || '').trim()
  const phone = String(body.phone || '').trim()
  const detail = String(body.detail || '').trim()
  if (!name) {
    throw new BadRequestError('收件人姓名不能为空')
  }
  if (!/^1\d{10}$/.test(phone)) {
    throw new BadRequestError('请输入 11 位手机号')
  }
  if (detail.length < 5) {
    throw new BadRequestError('详细地址至少 5 个字')
  }
  return { name, phone, detail }
}

export function registerAddressRoutes(router) {
  router.get('/api/addresses', async (req, res) => {
    const user = await resolveUser(req)
    const rows = await all(
      'SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC, id DESC',
      user.id,
    )
    ok(res, rows.map(mapAddress))
  })

  router.post('/api/addresses', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const { name, phone, detail } = validateAddress(body)

    const row = await get('SELECT COUNT(*) AS count FROM addresses WHERE user_id = ?', user.id)
    const makeDefault = body.isDefault !== undefined ? Boolean(body.isDefault) : Number(row.count) === 0
    if (makeDefault) {
      await run('UPDATE addresses SET is_default = false WHERE user_id = ?', user.id)
    }
    const id = `a${Date.now()}`
    await run(
      `INSERT INTO addresses (id, user_id, name, phone, detail, short, is_default)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      user.id,
      name,
      phone,
      detail,
      detail.slice(0, 6),
      makeDefault,
    )
    created(res, mapAddress(await get('SELECT * FROM addresses WHERE id = ?', id)))
  })

  router.put('/api/addresses/:id', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const existing = await get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', params.id, user.id)
    if (!existing) {
      return fail(res, 404, '地址不存在')
    }
    const body = await readJson(req)
    const merged = {
      name: body.name ?? existing.name,
      phone: body.phone ?? existing.phone,
      detail: body.detail ?? existing.detail,
    }
    const { name, phone, detail } = validateAddress(merged)

    if (body.isDefault) {
      await run('UPDATE addresses SET is_default = false WHERE user_id = ?', user.id)
    }
    await run(
      'UPDATE addresses SET name = ?, phone = ?, detail = ?, short = ?, is_default = ? WHERE id = ?',
      name,
      phone,
      detail,
      detail.slice(0, 6),
      body.isDefault ? true : Boolean(existing.is_default),
      params.id,
    )
    ok(res, mapAddress(await get('SELECT * FROM addresses WHERE id = ?', params.id)))
  })

  const setDefault = async (req, res, { params }) => {
    const user = await resolveUser(req)
    const existing = await get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', params.id, user.id)
    if (!existing) {
      return fail(res, 404, '地址不存在')
    }
    await run('UPDATE addresses SET is_default = false WHERE user_id = ?', user.id)
    await run('UPDATE addresses SET is_default = true WHERE id = ?', params.id)
    ok(res, mapAddress(await get('SELECT * FROM addresses WHERE id = ?', params.id)))
  }
  router.patch('/api/addresses/:id/default', setDefault)
  router.post('/api/addresses/:id/default', setDefault)

  router.delete('/api/addresses/:id', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const existing = await get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', params.id, user.id)
    if (!existing) {
      return fail(res, 404, '地址不存在')
    }
    await run('DELETE FROM addresses WHERE id = ?', params.id)
    if (existing.is_default) {
      const next = await get('SELECT * FROM addresses WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1', user.id)
      if (next) {
        await run('UPDATE addresses SET is_default = true WHERE id = ?', next.id)
      }
    }
    ok(res, { id: params.id })
  })
}
