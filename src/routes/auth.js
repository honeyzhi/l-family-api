import { createSession, destroySession, getAuthUser, publicUser, resolveUser } from '../auth.js'
import { hashPassword, verifyPassword } from '../admin/security.js'
import { ensureUserArchiveCards } from '../archive-init.js'
import { get, run } from '../db.js'
import { isMailConfigured, sendVerificationEmail } from '../mailer.js'
import { BadRequestError, fail, ok, readJson } from '../response.js'
import { syncAppPasswordToAdmin } from '../sync-account.js'
import { codeErrorMessage, DEMO_CODE, issueVerificationCode, verifyVerificationCode } from '../verification.js'

export { DEMO_CODE }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DEFAULT_AVATAR = '/static/images/lf/avatar-user.svg'
const SCRYPT_MARK = 'scrypt$'

// 登录失败限流：同一 IP + 账号 10 分钟内最多失败 5 次
const LOGIN_WINDOW_MS = 10 * 60 * 1000
const LOGIN_MAX_FAILS = 5
const loginFails = new Map()

function failKey(req, account) {
  return `${req.socket?.remoteAddress || ''}:${String(account).toLowerCase()}`
}

function isLoginBlocked(key) {
  const record = loginFails.get(key)
  if (!record) return false
  if (Date.now() - record.firstAt > LOGIN_WINDOW_MS) {
    loginFails.delete(key)
    return false
  }
  return record.count >= LOGIN_MAX_FAILS
}

function recordLoginFail(key) {
  const now = Date.now()
  const record = loginFails.get(key)
  if (!record || now - record.firstAt > LOGIN_WINDOW_MS) {
    loginFails.set(key, { count: 1, firstAt: now })
  }
  else {
    record.count += 1
  }
  if (loginFails.size > 5000) {
    for (const [itemKey, item] of loginFails) {
      if (now - item.firstAt > LOGIN_WINDOW_MS) loginFails.delete(itemKey)
    }
  }
}

/** 校验小程序用户密码：兼容旧明文账号，登录成功时惰性升级为 scrypt 哈希 */
async function checkAppPassword(user, plain) {
  const input = String(plain)
  if (verifyPassword(input, user.password)) {
    return true
  }
  if (!String(user.password || '').startsWith(SCRYPT_MARK) && user.password === input) {
    await run('UPDATE users SET password = ? WHERE id = ?', hashPassword(input), user.id)
    return true
  }
  return false
}

async function loginPayload(user) {
  // 注册成功与每次登录都兜底初始化个人图鉴（幂等，保证新账号立刻有完整卡池）
  await ensureUserArchiveCards(user.id)
  return {
    token: await createSession(user.id),
    expiresIn: 7 * 24 * 3600,
    user: publicUser(user),
  }
}

/** 根据邮箱生成不重复的用户名 */
async function uniqueUsername(base) {
  const cleaned = base.replace(/[^\w.-]/g, '').slice(0, 20) || 'user'
  let username = cleaned
  let suffix = 1
  while (await get('SELECT id FROM users WHERE username = ?', username)) {
    suffix += 1
    username = `${cleaned}${suffix}`
  }
  return username
}

export function registerAuthRoutes(router) {
  router.post('/api/auth/login', async (req, res) => {
    const body = await readJson(req)
    const email = String(body.email || '').trim().toLowerCase()

    // 邮箱 + 密码登录
    if (email && body.password) {
      const key = failKey(req, email)
      if (isLoginBlocked(key)) {
        return fail(res, 429, '登录失败次数过多，请 10 分钟后再试')
      }
      const user = await get('SELECT * FROM users WHERE email = ?', email)
      if (!user || !await checkAppPassword(user, body.password)) {
        recordLoginFail(key)
        // 用 400 而不是 401：前端把 401 当作登录态过期，会清 token 并跳登录页
        return fail(res, 400, '邮箱或密码错误')
      }
      loginFails.delete(key)
      return ok(res, await loginPayload(user))
    }

    // 用户名 + 密码登录（演示账号 demo）
    if (body.username && body.password) {
      const account = String(body.username)
      const key = failKey(req, account)
      if (isLoginBlocked(key)) {
        return fail(res, 429, '登录失败次数过多，请 10 分钟后再试')
      }
      const user = await get('SELECT * FROM users WHERE username = ?', account)
      if (!user || !await checkAppPassword(user, body.password)) {
        recordLoginFail(key)
        return fail(res, 400, '用户名或密码错误')
      }
      loginFails.delete(key)
      return ok(res, await loginPayload(user))
    }

    // 邮箱 + 验证码登录
    const account = String(body.email || body.account || '').trim().toLowerCase()
    const code = String(body.code || '').trim()
    if (!account) {
      throw new BadRequestError('请输入邮箱')
    }
    if (!EMAIL_RE.test(account)) {
      throw new BadRequestError('请输入正确的邮箱')
    }
    const user = await get('SELECT * FROM users WHERE lower(email) = ?', account)
    if (!user) {
      return fail(res, 400, '该邮箱尚未注册，请先注册')
    }
    if (!verifyVerificationCode(account, code)) {
      return fail(res, 400, codeErrorMessage())
    }
    ok(res, await loginPayload(user))
  })

  // 发送邮箱验证码：配置了 SMTP 时真实发信，否则返回演示码
  router.post('/api/auth/send-code', async (req, res) => {
    const body = await readJson(req)
    const email = String(body.email || '').trim().toLowerCase()
    if (!EMAIL_RE.test(email)) {
      throw new BadRequestError('邮箱格式不正确')
    }
    const code = issueVerificationCode(email)
    if (!isMailConfigured()) {
      return ok(res, { email, code, expiresIn: 300, demo: true }, '验证码已发送（演示环境直接返回）')
    }
    try {
      await sendVerificationEmail(email, code)
    }
    catch (error) {
      console.error('[send-code] 验证码邮件发送失败:', error)
      return fail(res, 502, '验证码邮件发送失败，请稍后重试')
    }
    ok(res, { email, expiresIn: 300, demo: false }, '验证码已发送，请查收邮箱')
  })

  // 注册：仅支持邮箱注册（email + code + password）
  router.post('/api/auth/register', async (req, res) => {
    const body = await readJson(req)
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')
    let name = String(body.name || '').trim()

    if (!email) {
      throw new BadRequestError('请填写邮箱')
    }
    if (!EMAIL_RE.test(email)) {
      throw new BadRequestError('邮箱格式不正确')
    }
    if (await get('SELECT id FROM users WHERE email = ?', email)) {
      return fail(res, 409, '该邮箱已注册，请直接登录')
    }
    if (!verifyVerificationCode(email, body.code)) {
      return fail(res, 400, codeErrorMessage())
    }
    if (password.length < 6 || password.length > 64) {
      throw new BadRequestError('密码长度需为 6-64 位')
    }
    if (!name) {
      name = email.split('@')[0]
    }
    if (name.length > 24) {
      throw new BadRequestError('昵称最多 24 个字')
    }

    const username = await uniqueUsername(email.split('@')[0])
    const result = await run(
      `INSERT INTO users (username, password, name, bio, avatar, email)
       VALUES (?, ?, ?, '', ?, ?) RETURNING id`,
      username,
      hashPassword(password),
      name,
      DEFAULT_AVATAR,
      email,
    )
    const user = await get('SELECT * FROM users WHERE id = ?', Number(result.lastInsertRowid))
    ok(res, await loginPayload(user), '注册成功')
  })

  router.post('/api/auth/reset-password', async (req, res) => {
    const body = await readJson(req)
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')
    if (!EMAIL_RE.test(email)) {
      throw new BadRequestError('邮箱格式不正确')
    }
    if (password.length < 6 || password.length > 64) {
      throw new BadRequestError('密码长度需为 6-64 位')
    }
    const user = await get('SELECT * FROM users WHERE email = ?', email)
    if (!user) {
      return fail(res, 404, '该邮箱尚未注册')
    }
    if (!verifyVerificationCode(email, body.code)) {
      return fail(res, 400, codeErrorMessage())
    }
    await run('UPDATE users SET password = ? WHERE id = ?', hashPassword(password), user.id)
    await syncAppPasswordToAdmin(user.email, user.password, password)
    ok(res, null, '密码已重置，请重新登录')
  })

  router.get('/api/auth/me', async (req, res) => {
    const authUser = await getAuthUser(req)
    ok(res, authUser ? publicUser(authUser) : publicUser(await resolveUser(req)))
  })

  router.post('/api/auth/logout', async (req, res) => {
    await destroySession(req)
    ok(res, null, '已退出登录')
  })
}
