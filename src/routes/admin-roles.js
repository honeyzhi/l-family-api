import { requireAdmin, SUPER_ROLE_CODE } from '../admin/auth.js'
import { collectAncestorIds, listAllMenus } from '../admin/menus.js'
import { formatDateTime } from '../admin/security.js'
import { all, get, run, transaction } from '../db.js'
import { BadRequestError, fail, ok, readJson } from '../response.js'

const ROLE_CODE_RE = /^[A-Za-z][A-Za-z0-9_]{1,29}$/

function parseId(value) {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new BadRequestError('参数 id 不正确')
  }
  return id
}

function toRoleRecord(row, userCount) {
  return {
    roleId: Number(row.id),
    roleName: row.role_name,
    roleCode: row.role_code,
    description: row.description || '',
    enabled: Number(row.enabled) === 1,
    isSystem: Number(row.is_system) === 1,
    userCount: Number(userCount || 0),
    createTime: formatDateTime(row.created_at),
    updateTime: formatDateTime(row.updated_at),
  }
}

function parseEnabled(value, fallback = 1) {
  if (value === undefined || value === null || value === '') {
    return fallback
  }
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0
}

function normalizeRoleFields(body) {
  const roleName = String(body.roleName ?? '').trim()
  const roleCode = String(body.roleCode ?? '').trim()
  const description = String(body.description ?? '').trim()

  if (!roleName) {
    throw new BadRequestError('请填写角色名称')
  }
  if (roleName.length > 30) {
    throw new BadRequestError('角色名称最多 30 个字')
  }
  if (!ROLE_CODE_RE.test(roleCode)) {
    throw new BadRequestError('角色标识需以字母开头，由 2-30 位字母、数字或下划线组成')
  }
  if (description.length > 200) {
    throw new BadRequestError('角色描述最多 200 个字')
  }
  return { roleName, roleCode, description }
}

async function getRoleRecord(id) {
  const row = await get(
    `SELECT r.*, (SELECT COUNT(*) FROM admin_user_roles ur WHERE ur.role_id = r.id) AS user_count
     FROM admin_roles r WHERE r.id = ?`,
    id,
  )
  return row ? toRoleRecord(row, row.user_count) : null
}

/**
 * 计算某角色已授权的菜单。
 * menuIds 为全部已授权节点（含自动补齐的祖先），checkedIds 为权限树需要勾选的节点。
 * 前端权限树使用 check-strictly 模式（父子独立勾选），因此两者一致。
 */
async function getRolePermissionState(roleId) {
  const rows = await listAllMenus()
  const grantedRows = await all('SELECT menu_id FROM admin_role_menus WHERE role_id = ?', roleId)
  const granted = new Set(grantedRows.map(row => Number(row.menu_id)))
  const menuIds = rows.map(row => Number(row.id)).filter(id => granted.has(id)).sort((a, b) => a - b)
  return { menuIds, checkedIds: [...menuIds] }
}

export function registerAdminRoleRoutes(router) {
  // 角色列表（分页 + 条件筛选）
  router.get('/api/admin/roles', async (req, res, { url }) => {
    const auth = await requireAdmin(req, res, { page: 'Role' })
    if (!auth) {
      return
    }

    const current = Math.max(1, Number.parseInt(url.searchParams.get('current') || '1', 10) || 1)
    const size = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('size') || '10', 10) || 10))
    const roleName = (url.searchParams.get('roleName') || '').trim().toLowerCase()
    const roleCode = (url.searchParams.get('roleCode') || '').trim().toLowerCase()
    const description = (url.searchParams.get('description') || '').trim().toLowerCase()
    const enabledParam = (url.searchParams.get('enabled') || '').trim()

    const where = []
    const params = []
    if (roleName) {
      where.push('LOWER(r.role_name) LIKE ?')
      params.push(`%${roleName}%`)
    }
    if (roleCode) {
      where.push('LOWER(r.role_code) LIKE ?')
      params.push(`%${roleCode}%`)
    }
    if (description) {
      where.push('LOWER(r.description) LIKE ?')
      params.push(`%${description}%`)
    }
    if (enabledParam !== '') {
      where.push('r.enabled = ?')
      params.push(parseEnabled(enabledParam))
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''

    const totalRow = await get(`SELECT COUNT(*) AS count FROM admin_roles r ${whereSql}`, ...params)
    const total = Number(totalRow?.count || 0)
    const rows = await all(
      `SELECT r.*, (SELECT COUNT(*) FROM admin_user_roles ur WHERE ur.role_id = r.id) AS user_count
       FROM admin_roles r ${whereSql}
       ORDER BY r.id ASC LIMIT ? OFFSET ?`,
      ...params,
      size,
      (current - 1) * size,
    )

    ok(res, {
      records: rows.map(row => toRoleRecord(row, row.user_count)),
      total,
      current,
      size,
    })
  })

  // 角色下拉选项（用户管理分配角色时使用）
  router.get('/api/admin/roles/options', async (req, res) => {
    const auth = await requireAdmin(req, res)
    if (!auth) {
      return
    }
    const rows = await all('SELECT * FROM admin_roles ORDER BY id ASC')
    const options = rows
      .filter(row => auth.access.isSuper || row.role_code !== SUPER_ROLE_CODE)
      .map(row => ({
        roleId: Number(row.id),
        roleName: row.role_name,
        roleCode: row.role_code,
        description: row.description || '',
        enabled: Number(row.enabled) === 1,
        isSystem: Number(row.is_system) === 1,
      }))
    ok(res, options)
  })

  // 新增角色
  router.post('/api/admin/roles', async (req, res) => {
    const auth = await requireAdmin(req, res, { page: 'Role', button: ['Role', 'add'] })
    if (!auth) {
      return
    }

    const body = await readJson(req)
    const fields = normalizeRoleFields(body)
    const enabled = parseEnabled(body.enabled, 1)

    if (await get('SELECT id FROM admin_roles WHERE LOWER(role_code) = LOWER(?)', fields.roleCode)) {
      return fail(res, 409, '角色标识已存在')
    }
    if (await get('SELECT id FROM admin_roles WHERE role_name = ?', fields.roleName)) {
      return fail(res, 409, '角色名称已存在')
    }

    const now = new Date().toISOString()
    const result = await run(
      `INSERT INTO admin_roles (role_name, role_code, description, enabled, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?) RETURNING id`,
      fields.roleName,
      fields.roleCode,
      fields.description,
      enabled,
      now,
      now,
    )
    ok(res, await getRoleRecord(Number(result.lastInsertRowid)), '角色创建成功')
  })

  // 编辑角色
  router.put('/api/admin/roles/:id', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'Role', button: ['Role', 'edit'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const target = await get('SELECT * FROM admin_roles WHERE id = ?', id)
    if (!target) {
      return fail(res, 404, '角色不存在')
    }

    const isSystemRole = Number(target.is_system) === 1 || target.role_code === SUPER_ROLE_CODE
    if (isSystemRole && !auth.access.isSuper) {
      return fail(res, 403, '无权修改系统内置角色')
    }

    const body = await readJson(req)
    const fields = normalizeRoleFields(body)
    let enabled = parseEnabled(body.enabled, Number(target.enabled))

    if (isSystemRole) {
      if (fields.roleCode !== target.role_code) {
        throw new BadRequestError('系统内置角色的角色标识不可修改')
      }
      if (enabled !== 1) {
        throw new BadRequestError('系统内置角色不可禁用')
      }
      enabled = 1
    }

    if (await get('SELECT id FROM admin_roles WHERE LOWER(role_code) = LOWER(?) AND id <> ?', fields.roleCode, id)) {
      return fail(res, 409, '角色标识已存在')
    }
    if (await get('SELECT id FROM admin_roles WHERE role_name = ? AND id <> ?', fields.roleName, id)) {
      return fail(res, 409, '角色名称已存在')
    }

    await run(
      'UPDATE admin_roles SET role_name = ?, role_code = ?, description = ?, enabled = ?, updated_at = ? WHERE id = ?',
      fields.roleName,
      fields.roleCode,
      fields.description,
      enabled,
      new Date().toISOString(),
      id,
    )
    ok(res, await getRoleRecord(id), '角色更新成功')
  })

  // 删除角色
  router.delete('/api/admin/roles/:id', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'Role', button: ['Role', 'delete'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const target = await get('SELECT * FROM admin_roles WHERE id = ?', id)
    if (!target) {
      return fail(res, 404, '角色不存在')
    }
    if (Number(target.is_system) === 1 || target.role_code === SUPER_ROLE_CODE) {
      throw new BadRequestError('系统内置角色不可删除')
    }

    const countRow = await get('SELECT COUNT(*) AS count FROM admin_user_roles WHERE role_id = ?', id)
    const userCount = Number(countRow?.count || 0)
    if (userCount > 0) {
      throw new BadRequestError(`该角色下还有 ${userCount} 个用户，请先移除关联后再删除`)
    }

    await run('DELETE FROM admin_roles WHERE id = ?', id)
    ok(res, null, '角色删除成功')
  })

  // 查询角色权限
  router.get('/api/admin/roles/:id/permissions', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'Role', button: ['Role', 'permission'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const target = await get('SELECT * FROM admin_roles WHERE id = ?', id)
    if (!target) {
      return fail(res, 404, '角色不存在')
    }

    const state = await getRolePermissionState(id)
    ok(res, { roleId: id, ...state })
  })

  // 保存角色权限（自动补齐所选节点的祖先目录/页面）
  router.put('/api/admin/roles/:id/permissions', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'Role', button: ['Role', 'permission'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const target = await get('SELECT * FROM admin_roles WHERE id = ?', id)
    if (!target) {
      return fail(res, 404, '角色不存在')
    }
    if (target.role_code === SUPER_ROLE_CODE) {
      throw new BadRequestError('超级管理员默认拥有全部权限，无需分配')
    }

    const body = await readJson(req)
    const rawIds = body.menuIds !== undefined ? body.menuIds : body.checkedIds
    if (!Array.isArray(rawIds)) {
      throw new BadRequestError('menuIds 需为数组')
    }
    const selectedIds = [...new Set(rawIds.map(item => Number(item)).filter(item => Number.isInteger(item) && item > 0))]

    const rows = await listAllMenus()
    const existingIds = new Set(rows.map(row => Number(row.id)))
    const invalidIds = selectedIds.filter(menuId => !existingIds.has(menuId))
    if (invalidIds.length > 0) {
      throw new BadRequestError('包含不存在的菜单节点')
    }

    // 非超级管理员只能授予自己已拥有的权限，防止越权提权
    if (!auth.access.isSuper) {
      const ownIds = new Set(auth.access.menus.map(row => Number(row.id)))
      if (selectedIds.some(menuId => !ownIds.has(menuId))) {
        return fail(res, 403, '无权授予超出自身范围的权限')
      }
    }

    const finalIds = new Set(selectedIds)
    for (const menuId of selectedIds) {
      for (const ancestorId of collectAncestorIds(rows, menuId)) {
        finalIds.add(ancestorId)
      }
    }
    const orderedIds = rows.map(row => Number(row.id)).filter(menuId => finalIds.has(menuId))

    await transaction(async () => {
      await run('DELETE FROM admin_role_menus WHERE role_id = ?', id)
      for (const menuId of orderedIds) {
        await run('INSERT INTO admin_role_menus (role_id, menu_id) VALUES (?, ?)', id, menuId)
      }
      await run('UPDATE admin_roles SET updated_at = ? WHERE id = ?', new Date().toISOString(), id)
    })

    const state = await getRolePermissionState(id)
    ok(res, { roleId: id, ...state }, '权限保存成功')
  })
}
