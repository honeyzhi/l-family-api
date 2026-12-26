import { randomBytes } from 'node:crypto'
import { all, get, run } from '../db.js'
import { fail } from '../response.js'

export const SESSION_DAYS = 7
export const SUPER_ROLE_CODE = 'R_SUPER'

/** 从 Authorization: Bearer <token> 中取出 token */
export function getBearerToken(req) {
  const header = req.headers.authorization || ''
  return header.startsWith('Bearer ') ? header.slice(7).trim() : ''
}

/** 创建后台登录会话（7 天有效） */
export async function createAdminSession(userId) {
  const token = randomBytes(32).toString('hex')
  const now = new Date()
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 24 * 3600 * 1000)
  await run(
    'INSERT INTO admin_sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
    token,
    userId,
    expiresAt.toISOString(),
    now.toISOString(),
  )
  return { token, expiresIn: SESSION_DAYS * 24 * 3600 }
}

/** 删除当前请求携带的会话 */
export async function destroyAdminSession(req) {
  const token = getBearerToken(req)
  if (token) {
    await run('DELETE FROM admin_sessions WHERE token = ?', token)
  }
}

/** 删除某个后台用户的全部会话（可保留当前会话） */
export async function revokeAdminSessions(userId, exceptToken = '') {
  if (exceptToken) {
    await run('DELETE FROM admin_sessions WHERE user_id = ? AND token <> ?', userId, exceptToken)
    return
  }
  await run('DELETE FROM admin_sessions WHERE user_id = ?', userId)
}

/**
 * 计算后台账号的权限：
 * - R_SUPER 角色拥有全部启用菜单/按钮的权限（隐式全权限）
 * - 其他角色取所有「启用角色」授予的「启用菜单」并集
 * - 按钮只有在其所属页面也被授予时才生效
 */
export async function getAdminAccess(admin) {
  const roles = await all(
    `SELECT r.* FROM admin_roles r
     JOIN admin_user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = ? AND r.enabled = 1
     ORDER BY r.id ASC`,
    admin.id,
  )
  const roleIds = roles.map(role => Number(role.id))
  const roleCodes = roles.map(role => role.role_code)
  const isSuper = roleCodes.includes(SUPER_ROLE_CODE)

  let rows = []
  if (isSuper) {
    rows = await all('SELECT * FROM admin_menus WHERE enabled = 1 ORDER BY sort ASC, id ASC')
  }
  else if (roleIds.length > 0) {
    const placeholders = roleIds.map(() => '?').join(', ')
    rows = await all(
      `SELECT DISTINCT m.* FROM admin_menus m
       JOIN admin_role_menus rm ON rm.menu_id = m.id
       WHERE rm.role_id IN (${placeholders}) AND m.enabled = 1
       ORDER BY m.sort ASC, m.id ASC`,
      ...roleIds,
    )
  }

  const byId = new Map(rows.map(row => [Number(row.id), row]))
  const pages = new Set()
  const buttons = new Set()

  for (const row of rows) {
    if (row.type === 'menu') {
      pages.add(row.name)
    }
  }
  for (const row of rows) {
    if (row.type !== 'button') {
      continue
    }
    const parent = byId.get(Number(row.parent_id))
    if (parent && parent.type === 'menu' && row.auth_mark) {
      buttons.add(`${parent.name}:${row.auth_mark}`)
    }
  }

  return {
    roles,
    roleIds,
    roleCodes,
    isSuper,
    menus: rows,
    pages,
    buttons,
    hasPage: name => isSuper || pages.has(name),
    hasButton: (pageName, mark) => isSuper || buttons.has(`${pageName}:${mark}`),
  }
}

/**
 * 校验后台登录态与权限。
 * 未登录/会话过期返回 401；已登录但无权限返回 403；校验通过返回 { admin, access, token }。
 *
 * @param {object} req
 * @param {object} res
 * @param {{ page?: string, anyPage?: string[], button?: [string, string] }} [options]
 */
export async function requireAdmin(req, res, options = {}) {
  const token = getBearerToken(req)
  if (!token) {
    fail(res, 401, '未登录或登录已过期，请重新登录')
    return null
  }

  const session = await get('SELECT * FROM admin_sessions WHERE token = ?', token)
  if (!session) {
    fail(res, 401, '未登录或登录已过期，请重新登录')
    return null
  }

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await run('DELETE FROM admin_sessions WHERE token = ?', token)
    fail(res, 401, '登录已过期，请重新登录')
    return null
  }

  const admin = await get('SELECT * FROM admin_users WHERE id = ?', session.user_id)
  if (!admin) {
    await run('DELETE FROM admin_sessions WHERE token = ?', token)
    fail(res, 401, '账号不存在，请重新登录')
    return null
  }
  if (admin.status !== '1') {
    await run('DELETE FROM admin_sessions WHERE user_id = ?', admin.id)
    fail(res, 401, '账号已被禁用，请联系管理员')
    return null
  }

  const access = await getAdminAccess(admin)

  if (options.page && !access.hasPage(options.page)) {
    fail(res, 403, '无权访问该页面')
    return null
  }
  if (options.anyPage && !options.anyPage.some(name => access.hasPage(name))) {
    fail(res, 403, '无权访问该页面')
    return null
  }
  if (options.button) {
    const [pageName, mark] = options.button
    if (!access.hasButton(pageName, mark)) {
      fail(res, 403, '无权执行该操作')
      return null
    }
  }

  return { admin, access, token, session }
}
