import { hashPassword, verifyPassword } from './admin/security.js'
import { get, run } from './db.js'

/**
 * 小程序用户与后台超管共用同一邮箱账号：
 * 任一侧修改头像、昵称或密码时，同步到另一侧，避免两份用户资料不一致。
 */

/** 小程序更新资料 → 同步头像与昵称到同邮箱后台账号 */
export async function syncAppProfileToAdmin(email, name, avatar) {
  if (!email) return
  await run(
    'UPDATE admin_users SET name = ?, avatar = ?, updated_at = ? WHERE lower(email) = ?',
    name,
    avatar,
    new Date().toISOString(),
    String(email).toLowerCase(),
  )
}

/** 后台更新资料 → 同步头像与昵称到同邮箱小程序用户 */
export async function syncAdminProfileToApp(email, name, avatar) {
  if (!email) return
  await run(
    'UPDATE users SET name = ?, avatar = ? WHERE lower(email) = ?',
    name,
    avatar,
    String(email).toLowerCase(),
  )
  // 昵称变更后，名下商品的卖家名也要跟着更新
  await run(
    'UPDATE items SET seller = ? WHERE owner_id IN (SELECT id FROM users WHERE lower(email) = ?)',
    name,
    String(email).toLowerCase(),
  )
}

/** 小程序重置密码 → 仅当同邮箱后台账号原本同密码时同步新密码 */
export async function syncAppPasswordToAdmin(email, oldAppPassword, newPassword) {
  if (!email) return
  const admin = await get('SELECT id, password_hash FROM admin_users WHERE lower(email) = ?', String(email).toLowerCase())
  if (admin && verifyPassword(oldAppPassword, admin.password_hash)) {
    await run(
      'UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?',
      hashPassword(newPassword),
      new Date().toISOString(),
      admin.id,
    )
  }
}

/** 后台修改密码 → 仅当同邮箱小程序用户原本同密码时同步新密码 */
export async function syncAdminPasswordToApp(email, oldAdminPassword, newPassword) {
  if (!email) return
  const appUser = await get('SELECT id, password FROM users WHERE lower(email) = ?', String(email).toLowerCase())
  // 兼容旧明文账号与已升级的 scrypt 哈希
  if (appUser && (appUser.password === oldAdminPassword || verifyPassword(oldAdminPassword, appUser.password))) {
    await run('UPDATE users SET password = ? WHERE id = ?', hashPassword(newPassword), appUser.id)
  }
}
