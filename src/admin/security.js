import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const KEY_LENGTH = 64
const SCRYPT_PREFIX = 'scrypt'

/** 生成密码哈希：scrypt$<salt>$<hash> */
export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(String(password), salt, KEY_LENGTH).toString('hex')
  return `${SCRYPT_PREFIX}$${salt}$${hash}`
}

/** 校验密码，使用 timingSafeEqual 避免时序攻击 */
export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || '').split('$')
  if (scheme !== SCRYPT_PREFIX || !salt || !hash) {
    return false
  }
  const expected = Buffer.from(hash, 'hex')
  const candidate = scryptSync(String(password), salt, KEY_LENGTH)
  return expected.length === candidate.length && timingSafeEqual(expected, candidate)
}

/** 密码强度校验：6-32 位，不能全为空白 */
export function validatePassword(password, label = '密码') {
  const value = String(password ?? '')
  if (value.length < 6 || value.length > 32) {
    return `${label}长度需为 6-32 位`
  }
  if (!value.trim()) {
    return `${label}不能全为空格`
  }
  return ''
}

/** 把 SQLite 字符串 / Postgres Date 统一格式化为 YYYY-MM-DD HH:mm:ss */
export function formatDateTime(value) {
  if (!value) {
    return ''
  }
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value)
  }
  const pad = number => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
