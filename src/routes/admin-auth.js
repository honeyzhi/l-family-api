import { createAdminSession, destroyAdminSession, getAdminAccess, requireAdmin, revokeAdminSessions } from '../admin/auth.js'
import { formatDateTime, hashPassword, validatePassword, verifyPassword } from '../admin/security.js'
import { all, dialect, get, run } from '../db.js'
import { isMailConfigured, sendVerificationEmail } from '../mailer.js'
import { mapItem, mapOrder } from '../mappers.js'
import { BadRequestError, fail, ok, readJson } from '../response.js'
import { syncAdminPasswordToApp, syncAdminProfileToApp } from '../sync-account.js'
import { codeErrorMessage, issueVerificationCode, verifyVerificationCode } from '../verification.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^1[3-9]\d{9}$/
const GENDERS = ['男', '女', '保密']

// 登录失败限流：同一 IP + 用户名 10 分钟内最多失败 5 次
const LOGIN_WINDOW_MS = 10 * 60 * 1000
const LOGIN_MAX_FAILS = 5
const loginAttempts = new Map()

function attemptKey(req, username) {
  return `${req.socket?.remoteAddress || ''}:${username.toLowerCase()}`
}

function isLoginBlocked(key) {
  const record = loginAttempts.get(key)
  if (!record) {
    return false
  }
  if (Date.now() - record.firstAt > LOGIN_WINDOW_MS) {
    loginAttempts.delete(key)
    return false
  }
  return record.count >= LOGIN_MAX_FAILS
}

function recordLoginFailure(key) {
  const now = Date.now()
  const record = loginAttempts.get(key)
  if (!record || now - record.firstAt > LOGIN_WINDOW_MS) {
    loginAttempts.set(key, { count: 1, firstAt: now })
  }
  else {
    record.count += 1
  }
  // 防止 Map 无限增长
  if (loginAttempts.size > 5000) {
    for (const [itemKey, item] of loginAttempts) {
      if (now - item.firstAt > LOGIN_WINDOW_MS) {
        loginAttempts.delete(itemKey)
      }
    }
  }
}

/** 组装 /api/admin/user/info 返回的数据 */
export function buildAdminUserInfo(admin, access) {
  return {
    userId: Number(admin.id),
    userName: admin.username,
    nickName: admin.name || admin.username,
    email: admin.email || '',
    phone: admin.phone || '',
    gender: admin.gender || '男',
    avatar: admin.avatar || '',
    status: admin.status,
    roles: access.roleCodes,
    roleNames: access.roles.map(role => role.role_name),
    isSuper: access.isSuper,
    buttons: [...access.buttons],
    pages: [...access.pages],
    createTime: formatDateTime(admin.created_at),
    lastLoginTime: formatDateTime(admin.last_login_at),
  }
}

function normalizeProfile(body, current) {
  const name = body.nickName !== undefined ? String(body.nickName ?? '').trim() : (current.name || '')
  const email = body.email !== undefined ? String(body.email ?? '').trim() : (current.email || '')
  const phone = body.phone !== undefined ? String(body.phone ?? '').trim() : (current.phone || '')
  const gender = body.gender !== undefined ? String(body.gender ?? '').trim() : (current.gender || '男')
  const avatar = body.avatar !== undefined ? String(body.avatar ?? '').trim() : (current.avatar || '')

  if (!name) {
    throw new BadRequestError('昵称不能为空')
  }
  if (name.length > 24) {
    throw new BadRequestError('昵称最多 24 个字')
  }
  if (email && !EMAIL_RE.test(email)) {
    throw new BadRequestError('邮箱格式不正确')
  }
  if (phone && !PHONE_RE.test(phone)) {
    throw new BadRequestError('手机号格式不正确')
  }
  if (!GENDERS.includes(gender)) {
    throw new BadRequestError('性别取值不正确')
  }
  // 允许保存小程序压缩后的 base64 头像（约 20-80KB）
  if (avatar.length > 200000) {
    throw new BadRequestError('头像内容过大')
  }
  return { name, email, phone, gender, avatar }
}

export function registerAdminAuthRoutes(router) {
  // 登录
  router.post('/api/admin/login', async (req, res) => {
    const body = await readJson(req)
    const username = String(body.userName ?? body.username ?? '').trim()
    const password = String(body.password ?? '')

    if (!username || !password) {
      throw new BadRequestError('请输入用户名和密码')
    }

    const key = attemptKey(req, username)
    if (isLoginBlocked(key)) {
      return fail(res, 429, '登录失败次数过多，请 10 分钟后再试')
    }

    // 支持用户名或邮箱登录（小程序注册邮箱 2969768753@qq.com 可直接登录后台）
    const admin = await get('SELECT * FROM admin_users WHERE username = ? OR email = ?', username, username)
    if (!admin || !verifyPassword(password, admin.password_hash)) {
      recordLoginFailure(key)
      return fail(res, 400, '用户名或密码错误')
    }
    if (admin.status !== '1') {
      return fail(res, 403, '账号已被禁用，请联系管理员')
    }

    loginAttempts.delete(key)
    await run('UPDATE admin_users SET last_login_at = ? WHERE id = ?', new Date().toISOString(), admin.id)
    const session = await createAdminSession(admin.id)
    ok(res, { token: session.token, refreshToken: '', expiresIn: session.expiresIn }, '登录成功')
  })

  // 忘记密码：发送邮箱验证码（与小程序共用邮箱验证码通道）
  const resetCodeSentAt = new Map()
  router.post('/api/admin/forgot-password/send-code', async (req, res) => {
    const body = await readJson(req)
    const email = String(body.email ?? '').trim().toLowerCase()
    if (!EMAIL_RE.test(email)) {
      throw new BadRequestError('请输入正确的邮箱地址')
    }
    const admin = await get('SELECT id FROM admin_users WHERE lower(email) = ?', email)
    if (!admin) {
      return fail(res, 404, '该邮箱未绑定后台账号')
    }
    const lastSent = resetCodeSentAt.get(email) || 0
    if (Date.now() - lastSent < 60 * 1000) {
      return fail(res, 429, '验证码发送过于频繁，请 60 秒后再试')
    }
    const code = issueVerificationCode(email)
    if (!isMailConfigured()) {
      resetCodeSentAt.set(email, Date.now())
      return ok(res, { email, code, expiresIn: 300, demo: true }, '验证码已生成（演示环境直接返回）')
    }
    try {
      await sendVerificationEmail(email, code)
    }
    catch (error) {
      console.error('[admin forgot-password] 验证码邮件发送失败:', error)
      return fail(res, 502, '验证码邮件发送失败，请稍后重试')
    }
    resetCodeSentAt.set(email, Date.now())
    ok(res, { email, expiresIn: 300, demo: false }, '验证码已发送到邮箱，请查收')
  })

  // 忘记密码：校验验证码并重置后台密码
  router.post('/api/admin/forgot-password/reset', async (req, res) => {
    const body = await readJson(req)
    const email = String(body.email ?? '').trim().toLowerCase()
    const code = String(body.code ?? '').trim()
    const newPassword = String(body.newPassword ?? '')
    if (!EMAIL_RE.test(email)) {
      throw new BadRequestError('请输入正确的邮箱地址')
    }
    const passwordError = validatePassword(newPassword, '新密码')
    if (passwordError) {
      throw new BadRequestError(passwordError)
    }
    const admin = await get('SELECT * FROM admin_users WHERE lower(email) = ?', email)
    if (!admin) {
      return fail(res, 404, '该邮箱未绑定后台账号')
    }
    if (!verifyVerificationCode(email, code)) {
      return fail(res, 400, codeErrorMessage())
    }

    const newHash = hashPassword(newPassword)
    const samePasswordBefore = await get('SELECT password FROM users WHERE lower(email) = ?', email)
    await run(
      'UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?',
      newHash,
      new Date().toISOString(),
      admin.id,
    )
    await revokeAdminSessions(admin.id)

    // 同一邮箱的小程序用户与后台超管保持同密码：仅当原密码一致时同步
    if (samePasswordBefore && (
      samePasswordBefore.password === admin.password_hash
      || verifyPassword(samePasswordBefore.password, admin.password_hash)
    )) {
      await run('UPDATE users SET password = ? WHERE id = ?', newHash, samePasswordBefore.id)
      await run('DELETE FROM sessions WHERE user_id = ?', samePasswordBefore.id)
    }
    ok(res, null, '密码已重置，请使用新密码登录')
  })

  // 退出登录
  router.post('/api/admin/logout', async (req, res) => {
    await destroyAdminSession(req)
    ok(res, null, '已退出登录')
  })

  // 当前登录用户信息（含角色、按钮权限、可访问页面）
  router.get('/api/admin/user/info', async (req, res) => {
    const auth = await requireAdmin(req, res)
    if (!auth) {
      return
    }
    ok(res, buildAdminUserInfo(auth.admin, auth.access))
  })

  // 修改自己的资料
  router.put('/api/admin/user/profile', async (req, res) => {
    const auth = await requireAdmin(req, res)
    if (!auth) {
      return
    }
    const body = await readJson(req)
    const profile = normalizeProfile(body, auth.admin)
    await run(
      'UPDATE admin_users SET name = ?, email = ?, phone = ?, gender = ?, avatar = ?, updated_at = ? WHERE id = ?',
      profile.name,
      profile.email || null,
      profile.phone || null,
      profile.gender,
      profile.avatar,
      new Date().toISOString(),
      auth.admin.id,
    )
    // 同步头像与昵称到同邮箱的小程序用户
    await syncAdminProfileToApp(profile.email, profile.name, profile.avatar)
    const admin = await get('SELECT * FROM admin_users WHERE id = ?', auth.admin.id)
    const access = await getAdminAccess(admin)
    ok(res, buildAdminUserInfo(admin, access), '资料已更新')
  })

  // 修改自己的密码（修改后其他设备上的登录会失效）
  router.put('/api/admin/user/password', async (req, res) => {
    const auth = await requireAdmin(req, res)
    if (!auth) {
      return
    }
    const body = await readJson(req)
    const oldPassword = String(body.oldPassword ?? '')
    const newPassword = String(body.newPassword ?? '')

    if (!oldPassword) {
      throw new BadRequestError('请输入原密码')
    }
    if (!verifyPassword(oldPassword, auth.admin.password_hash)) {
      return fail(res, 400, '原密码不正确')
    }
    const passwordError = validatePassword(newPassword, '新密码')
    if (passwordError) {
      throw new BadRequestError(passwordError)
    }
    if (newPassword === oldPassword) {
      throw new BadRequestError('新密码不能与原密码相同')
    }

    await run(
      'UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?',
      hashPassword(newPassword),
      new Date().toISOString(),
      auth.admin.id,
    )
    await revokeAdminSessions(auth.admin.id, auth.token)
    await syncAdminPasswordToApp(auth.admin.email, oldPassword, newPassword)
    ok(res, null, '密码修改成功')
  })

  // 控制台统计
  router.get('/api/admin/dashboard/stats', async (req, res) => {
    const auth = await requireAdmin(req, res)
    if (!auth) {
      return
    }

    const countOf = async (table, where = '', ...params) => {
      const row = await get(`SELECT COUNT(*) AS count FROM ${table}${where ? ` WHERE ${where}` : ''}`, ...params)
      return Number(row?.count || 0)
    }

    const [
      adminCount, roleCount, menuCount, appUserCount, itemCount, orderCount, postCount,
      itemOnSaleCount, itemSoldCount, reviewCount, archiveCount, addressCount,
      chatThreadCount, chatMessageCount,
    ] = await Promise.all([
      countOf('admin_users'),
      countOf('admin_roles'),
      countOf('admin_menus'),
      countOf('users'),
      countOf('items'),
      countOf('orders'),
      countOf('posts'),
      countOf('items', "status = 'onsale'"),
      countOf('sold_items'),
      countOf('reviews'),
      countOf('archive_cards'),
      countOf('addresses'),
      countOf('chat_threads'),
      countOf('chat_messages'),
    ])

    const categoryStats = (await all(
      `SELECT cat, COUNT(*) AS count, COALESCE(AVG(price), 0) AS "avgPrice"
       FROM items GROUP BY cat ORDER BY count DESC, cat ASC`,
    )).map(row => ({ cat: row.cat, count: Number(row.count), avgPrice: Number(row.avgPrice || 0) }))

    const orderStatusStats = (await all(
      `SELECT status, COUNT(*) AS count, COALESCE(SUM(price), 0) AS "totalAmount"
       FROM orders GROUP BY status ORDER BY count DESC, status ASC`,
    )).map(row => ({ status: row.status, count: Number(row.count), totalAmount: Number(row.totalAmount || 0) }))

    const archiveStats = (await all(
      'SELECT state, COUNT(*) AS count FROM archive_cards GROUP BY state',
    )).map(row => ({ state: row.state, count: Number(row.count) }))

    const memberStats = (await all(
      `SELECT member, COUNT(*) AS count,
              SUM(CASE WHEN state = 'owned' THEN 1 ELSE 0 END) AS "ownedCount"
       FROM archive_cards GROUP BY member ORDER BY count DESC, member ASC LIMIT 8`,
    )).map(row => ({ member: row.member, count: Number(row.count), ownedCount: Number(row.ownedCount || 0) }))

    const orderAmountRow = await get(
      'SELECT COALESCE(SUM(price), 0) AS total, COALESCE(AVG(price), 0) AS avg FROM orders',
    )
    const completedAmountRow = await get(
      "SELECT COALESCE(SUM(price), 0) AS total FROM orders WHERE status = '已完成'",
    )

    const recentOrders = (await all('SELECT * FROM orders ORDER BY created_at DESC LIMIT 6')).map(mapOrder)
    const recentItems = (await all('SELECT * FROM items ORDER BY created_at DESC, id DESC LIMIT 6')).map(mapItem)
    const recentPosts = (await all('SELECT id, text, images, time, likes, comments, created_at FROM posts ORDER BY id DESC LIMIT 5'))
      .map(row => ({ ...row, images: (() => { try { return JSON.parse(row.images || '[]') } catch { return [] } })() }))
    const recentReviews = (await all('SELECT id, rating, text, item, time, anonymous, created_at FROM reviews ORDER BY id DESC LIMIT 5'))

    const roleDistribution = (await all(
      // 别名使用双引号，避免 Postgres 将未加引号的别名折叠为小写
      `SELECT r.id, r.role_name AS "roleName", r.role_code AS "roleCode", r.enabled, COUNT(ur.user_id) AS "userCount"
       FROM admin_roles r
       LEFT JOIN admin_user_roles ur ON ur.role_id = r.id
       GROUP BY r.id, r.role_name, r.role_code, r.enabled
       ORDER BY r.id ASC`,
    )).map(row => ({
      id: Number(row.id),
      roleName: row.roleName,
      roleCode: row.roleCode,
      enabled: Number(row.enabled) === 1,
      userCount: Number(row.userCount || 0),
    }))

    const adminRows = await all(
      `SELECT id, username, name, email, phone, avatar, gender, status, last_login_at, created_at
       FROM admin_users ORDER BY id ASC LIMIT 8`,
    )
    const roleRows = await all(
      `SELECT ur.user_id, r.role_name, r.role_code
       FROM admin_user_roles ur JOIN admin_roles r ON r.id = ur.role_id
       ORDER BY r.id ASC`,
    )
    const rolesByUser = new Map()
    for (const row of roleRows) {
      const userId = Number(row.user_id)
      if (!rolesByUser.has(userId)) {
        rolesByUser.set(userId, [])
      }
      rolesByUser.get(userId).push({ roleName: row.role_name, roleCode: row.role_code })
    }

    const recentAdmins = adminRows.map(row => ({
      id: Number(row.id),
      userName: row.username,
      nickName: row.name || row.username,
      email: row.email || '',
      phone: row.phone || '',
      avatar: row.avatar || '',
      gender: row.gender || '男',
      status: row.status,
      roles: (rolesByUser.get(Number(row.id)) || []).map(role => role.roleCode),
      roleNames: (rolesByUser.get(Number(row.id)) || []).map(role => role.roleName),
      lastLoginTime: formatDateTime(row.last_login_at),
      createTime: formatDateTime(row.created_at),
    }))

    const recentAppUsers = (await all(
      `SELECT id, username, name, email, phone, avatar, created_at
       FROM users ORDER BY id DESC LIMIT 5`,
    )).map(row => ({
      id: Number(row.id),
      userName: row.username,
      nickName: row.name || row.username,
      email: row.email || '',
      phone: row.phone || '',
      avatar: row.avatar || '',
      createTime: formatDateTime(row.created_at),
    }))

    ok(res, {
      adminCount,
      roleCount,
      menuCount,
      appUserCount,
      itemCount,
      orderCount,
      postCount,
      itemOnSaleCount,
      itemSoldCount,
      reviewCount,
      archiveCount,
      addressCount,
      chatThreadCount,
      chatMessageCount,
      categoryStats,
      orderStatusStats,
      archiveStats,
      memberStats,
      orderAmount: {
        total: Number(orderAmountRow?.total || 0),
        avg: Number(orderAmountRow?.avg || 0),
        completed: Number(completedAmountRow?.total || 0),
      },
      roleDistribution,
      recentAdmins,
      recentAppUsers,
      recentOrders,
      recentItems,
      recentPosts,
      recentReviews,
      system: {
        dialect,
        serverTime: new Date().toISOString(),
      },
    })
  })
}
