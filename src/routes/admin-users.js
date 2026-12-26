import { requireAdmin, revokeAdminSessions, SUPER_ROLE_CODE } from '../admin/auth.js'
import { DEFAULT_ADMIN_PASSWORD } from '../admin/seed.js'
import { formatDateTime, hashPassword, validatePassword } from '../admin/security.js'
import { all, get, run, transaction } from '../db.js'
import { BadRequestError, fail, ok, readJson } from '../response.js'

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^1[3-9]\d{9}$/
const GENDERS = ['男', '女', '保密']
const STATUSES = ['1', '2']

function parseId(value) {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new BadRequestError('参数 id 不正确')
  }
  return id
}

function toUserRecord(row, roles) {
  return {
    id: Number(row.id),
    avatar: row.avatar || '',
    status: row.status,
    userName: row.username,
    userGender: row.gender || '男',
    nickName: row.name || '',
    userPhone: row.phone || '',
    userEmail: row.email || '',
    userRoles: roles.map(role => role.role_code),
    roleIds: roles.map(role => Number(role.id)),
    roleNames: roles.map(role => role.role_name),
    createBy: '',
    createTime: formatDateTime(row.created_at),
    updateBy: '',
    updateTime: formatDateTime(row.updated_at),
    lastLoginTime: formatDateTime(row.last_login_at),
  }
}

async function loadRolesByIds(roleIds) {
  if (roleIds.length === 0) {
    return []
  }
  const placeholders = roleIds.map(() => '?').join(', ')
  return all(`SELECT * FROM admin_roles WHERE id IN (${placeholders}) ORDER BY id ASC`, ...roleIds)
}

async function loadUserRoles(userId) {
  return all(
    `SELECT r.id, r.role_name, r.role_code FROM admin_roles r
     JOIN admin_user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = ? ORDER BY r.id ASC`,
    userId,
  )
}

async function getUserRecord(id) {
  const row = await get('SELECT * FROM admin_users WHERE id = ?', id)
  if (!row) {
    return null
  }
  return toUserRecord(row, await loadUserRoles(id))
}

function normalizeRoleIds(value) {
  if (!Array.isArray(value)) {
    throw new BadRequestError('请至少选择一个角色')
  }
  const ids = [...new Set(value.map(item => Number(item)).filter(item => Number.isInteger(item) && item > 0))]
  if (ids.length === 0) {
    throw new BadRequestError('请至少选择一个角色')
  }
  return ids
}

function normalizeCommonFields(body) {
  const nickName = String(body.nickName ?? '').trim()
  const userGender = String(body.userGender ?? '男').trim() || '男'
  const userPhone = String(body.userPhone ?? '').trim()
  const userEmail = String(body.userEmail ?? '').trim()
  const status = String(body.status ?? '1').trim() || '1'
  const avatar = String(body.avatar ?? '').trim()

  if (!nickName) {
    throw new BadRequestError('请填写昵称')
  }
  if (nickName.length > 24) {
    throw new BadRequestError('昵称最多 24 个字')
  }
  if (!GENDERS.includes(userGender)) {
    throw new BadRequestError('性别取值不正确')
  }
  if (userPhone && !PHONE_RE.test(userPhone)) {
    throw new BadRequestError('手机号格式不正确')
  }
  if (userEmail && !EMAIL_RE.test(userEmail)) {
    throw new BadRequestError('邮箱格式不正确')
  }
  if (!STATUSES.includes(status)) {
    throw new BadRequestError('状态取值不正确')
  }
  if (avatar.length > 200000) {
    throw new BadRequestError('头像内容过大')
  }
  return { nickName, userGender, userPhone, userEmail, status, avatar }
}

async function countSuperAdmins() {
  const row = await get(
    `SELECT COUNT(DISTINCT u.id) AS count FROM admin_users u
     JOIN admin_user_roles ur ON ur.user_id = u.id
     JOIN admin_roles r ON r.id = ur.role_id
     WHERE r.role_code = ? AND u.status = '1'`,
    SUPER_ROLE_CODE,
  )
  return Number(row?.count || 0)
}

export function registerAdminUserRoutes(router) {
  // 用户列表（分页 + 条件筛选）
  router.get('/api/admin/users', async (req, res, { url }) => {
    const auth = await requireAdmin(req, res, { page: 'User' })
    if (!auth) {
      return
    }

    const current = Math.max(1, Number.parseInt(url.searchParams.get('current') || '1', 10) || 1)
    const size = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('size') || '10', 10) || 10))
    const userName = (url.searchParams.get('userName') || '').trim().toLowerCase()
    const userPhone = (url.searchParams.get('userPhone') || '').trim()
    const userEmail = (url.searchParams.get('userEmail') || '').trim().toLowerCase()
    const status = (url.searchParams.get('status') || '').trim()
    const userGender = (url.searchParams.get('userGender') || '').trim()

    const where = []
    const params = []
    if (userName) {
      where.push('(LOWER(username) LIKE ? OR LOWER(name) LIKE ?)')
      params.push(`%${userName}%`, `%${userName}%`)
    }
    if (userPhone) {
      where.push('phone LIKE ?')
      params.push(`%${userPhone}%`)
    }
    if (userEmail) {
      where.push('LOWER(email) LIKE ?')
      params.push(`%${userEmail}%`)
    }
    if (status) {
      where.push('status = ?')
      params.push(status)
    }
    if (userGender) {
      where.push('gender = ?')
      params.push(userGender)
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''

    const totalRow = await get(`SELECT COUNT(*) AS count FROM admin_users ${whereSql}`, ...params)
    const total = Number(totalRow?.count || 0)
    const rows = await all(
      `SELECT * FROM admin_users ${whereSql} ORDER BY id ASC LIMIT ? OFFSET ?`,
      ...params,
      size,
      (current - 1) * size,
    )

    const rolesByUser = new Map()
    if (rows.length > 0) {
      const ids = rows.map(row => Number(row.id))
      const placeholders = ids.map(() => '?').join(', ')
      const roleRows = await all(
        `SELECT ur.user_id, r.id, r.role_name, r.role_code FROM admin_user_roles ur
         JOIN admin_roles r ON r.id = ur.role_id
         WHERE ur.user_id IN (${placeholders}) ORDER BY r.id ASC`,
        ...ids,
      )
      for (const roleRow of roleRows) {
        const userId = Number(roleRow.user_id)
        if (!rolesByUser.has(userId)) {
          rolesByUser.set(userId, [])
        }
        rolesByUser.get(userId).push(roleRow)
      }
    }

    ok(res, {
      records: rows.map(row => toUserRecord(row, rolesByUser.get(Number(row.id)) || [])),
      total,
      current,
      size,
    })
  })

  // 新增用户
  router.post('/api/admin/users', async (req, res) => {
    const auth = await requireAdmin(req, res, { page: 'User', button: ['User', 'add'] })
    if (!auth) {
      return
    }

    const body = await readJson(req)
    const userName = String(body.userName ?? '').trim()
    if (!USERNAME_RE.test(userName)) {
      throw new BadRequestError('用户名需为 3-20 位字母、数字或下划线')
    }
    const fields = normalizeCommonFields(body)

    const rawPassword = body.password === undefined || body.password === null || body.password === ''
      ? DEFAULT_ADMIN_PASSWORD
      : String(body.password)
    const passwordError = validatePassword(rawPassword, '密码')
    if (passwordError) {
      throw new BadRequestError(passwordError)
    }

    const roleIds = normalizeRoleIds(body.roleIds)
    const roles = await loadRolesByIds(roleIds)
    if (roles.length !== roleIds.length) {
      throw new BadRequestError('包含不存在的角色')
    }
    if (!auth.access.isSuper && roles.some(role => role.role_code === SUPER_ROLE_CODE)) {
      return fail(res, 403, '无权分配超级管理员角色')
    }

    if (await get('SELECT id FROM admin_users WHERE username = ?', userName)) {
      return fail(res, 409, '用户名已存在')
    }

    const now = new Date().toISOString()
    const newId = await transaction(async () => {
      const result = await run(
        `INSERT INTO admin_users
           (username, password_hash, name, email, phone, gender, avatar, status, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        userName,
        hashPassword(rawPassword),
        fields.nickName,
        fields.userEmail || null,
        fields.userPhone || null,
        fields.userGender,
        fields.avatar,
        fields.status,
        null,
        now,
        now,
      )
      const userId = Number(result.lastInsertRowid)
      for (const roleId of roleIds) {
        await run('INSERT INTO admin_user_roles (user_id, role_id) VALUES (?, ?)', userId, roleId)
      }
      return userId
    })

    ok(res, await getUserRecord(newId), '用户创建成功')
  })

  // 编辑用户
  router.put('/api/admin/users/:id', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'User', button: ['User', 'edit'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const target = await get('SELECT * FROM admin_users WHERE id = ?', id)
    if (!target) {
      return fail(res, 404, '用户不存在')
    }
    const targetRoles = await loadUserRoles(id)
    const targetIsSuper = targetRoles.some(role => role.role_code === SUPER_ROLE_CODE)
    if (targetIsSuper && !auth.access.isSuper) {
      return fail(res, 403, '无权修改超级管理员账号')
    }

    const body = await readJson(req)
    const userName = String(body.userName ?? '').trim()
    if (!USERNAME_RE.test(userName)) {
      throw new BadRequestError('用户名需为 3-20 位字母、数字或下划线')
    }
    const fields = normalizeCommonFields(body)

    const isSelf = Number(target.id) === Number(auth.admin.id)
    if (isSelf && fields.status !== '1') {
      throw new BadRequestError('不能禁用当前登录账号')
    }

    const roleIds = normalizeRoleIds(body.roleIds)
    const roles = await loadRolesByIds(roleIds)
    if (roles.length !== roleIds.length) {
      throw new BadRequestError('包含不存在的角色')
    }
    const newHasSuper = roles.some(role => role.role_code === SUPER_ROLE_CODE)
    if (!auth.access.isSuper && newHasSuper) {
      return fail(res, 403, '无权分配超级管理员角色')
    }
    if (targetIsSuper && !newHasSuper) {
      throw new BadRequestError('不能移除超级管理员的超级管理员角色')
    }

    const duplicate = await get('SELECT id FROM admin_users WHERE username = ? AND id <> ?', userName, id)
    if (duplicate) {
      return fail(res, 409, '用户名已存在')
    }

    const rawPassword = body.password === undefined || body.password === null ? '' : String(body.password)
    let newPasswordHash = ''
    if (rawPassword !== '') {
      const passwordError = validatePassword(rawPassword, '密码')
      if (passwordError) {
        throw new BadRequestError(passwordError)
      }
      newPasswordHash = hashPassword(rawPassword)
    }

    const now = new Date().toISOString()
    await transaction(async () => {
      if (newPasswordHash) {
        await run(
          `UPDATE admin_users
           SET username = ?, name = ?, email = ?, phone = ?, gender = ?, avatar = ?, status = ?,
               password_hash = ?, updated_at = ?
           WHERE id = ?`,
          userName,
          fields.nickName,
          fields.userEmail || null,
          fields.userPhone || null,
          fields.userGender,
          fields.avatar,
          fields.status,
          newPasswordHash,
          now,
          id,
        )
      }
      else {
        await run(
          `UPDATE admin_users
           SET username = ?, name = ?, email = ?, phone = ?, gender = ?, avatar = ?, status = ?, updated_at = ?
           WHERE id = ?`,
          userName,
          fields.nickName,
          fields.userEmail || null,
          fields.userPhone || null,
          fields.userGender,
          fields.avatar,
          fields.status,
          now,
          id,
        )
      }

      await run('DELETE FROM admin_user_roles WHERE user_id = ?', id)
      for (const roleId of roleIds) {
        await run('INSERT INTO admin_user_roles (user_id, role_id) VALUES (?, ?)', id, roleId)
      }
    })

    // 被禁用或重置密码后，让该用户已有的登录会话失效（编辑自己时保留当前会话）
    if (fields.status !== '1' || newPasswordHash) {
      await revokeAdminSessions(id, isSelf ? auth.token : '')
    }

    ok(res, await getUserRecord(id), '用户更新成功')
  })

  // 删除用户
  router.delete('/api/admin/users/:id', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'User', button: ['User', 'delete'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const target = await get('SELECT * FROM admin_users WHERE id = ?', id)
    if (!target) {
      return fail(res, 404, '用户不存在')
    }
    if (Number(target.id) === Number(auth.admin.id)) {
      throw new BadRequestError('不能删除当前登录账号')
    }

    const targetRoles = await loadUserRoles(id)
    const targetIsSuper = targetRoles.some(role => role.role_code === SUPER_ROLE_CODE)
    if (targetIsSuper) {
      if (!auth.access.isSuper) {
        return fail(res, 403, '无权删除超级管理员账号')
      }
      if (await countSuperAdmins() <= 1) {
        throw new BadRequestError('系统至少需要保留一个可用的超级管理员')
      }
    }

    await run('DELETE FROM admin_users WHERE id = ?', id)
    ok(res, null, '用户删除成功')
  })
}
