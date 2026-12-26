import { isMailConfigured } from './mailer.js'

/** 未配置 SMTP 时使用的演示验证码（本地 / 测试环境） */
export const DEMO_CODE = '888666'
const TTL_MS = 5 * 60 * 1000
const codes = new Map()

/** 生成并记录邮箱验证码；未配置 SMTP 时直接返回演示验证码 */
export function issueVerificationCode(email) {
  const key = email.trim().toLowerCase()
  if (!isMailConfigured()) {
    return DEMO_CODE
  }
  const code = String(Math.floor(100000 + Math.random() * 900000))
  codes.set(key, { code, expiresAt: Date.now() + TTL_MS })
  return code
}

/** 校验邮箱验证码（真实验证码 5 分钟内有效且一次性使用；未配置 SMTP 时接受演示码） */
export function verifyVerificationCode(email, code) {
  const key = email.trim().toLowerCase()
  const input = String(code || '').trim()
  const saved = codes.get(key)
  if (saved && saved.expiresAt >= Date.now() && saved.code === input) {
    codes.delete(key)
    return true
  }
  if (!isMailConfigured() && input === DEMO_CODE) {
    return true
  }
  return false
}

/** 验证码错误提示 */
export function codeErrorMessage() {
  return isMailConfigured()
    ? '邮箱验证码错误或已过期，请重新获取'
    : `邮箱验证码错误（演示码 ${DEMO_CODE}）`
}
