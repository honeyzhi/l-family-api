/**
 * 同步管理后台 RBAC 到当前数据库（SQLite / Supabase Postgres）：
 * 1. 重建与小程序业务对齐的菜单与角色授权，移除模板菜单
 * 2. 将小程序真实注册用户（OWNER_EMAIL）设为超级管理员，密码同步
 * 3. 清理 @l-family.local 演示后台账号（仅真实库执行）
 *
 * 用法：node --env-file-if-exists=.env scripts/sync-admin.js
 */
import { close, get, run } from '../src/db.js'
import { ensureOwnerAdmin, OWNER_EMAIL, syncAdminMenus } from '../src/admin/seed.js'

const { menuIdByKey, roleIdByKey } = await syncAdminMenus()
const owner = await ensureOwnerAdmin()

const demoRows = await get(
  "SELECT COUNT(*) AS count FROM admin_users WHERE email LIKE '%@l-family.local'",
)
const demoCount = Number(demoRows?.count || 0)
if (demoCount > 0) {
  await run("DELETE FROM admin_users WHERE email LIKE '%@l-family.local'")
}

const adminCount = await get('SELECT COUNT(*) AS count FROM admin_users')
const menuCount = await get('SELECT COUNT(*) AS count FROM admin_menus')

console.log('管理后台同步完成：')
console.log(`  菜单：${menuIdByKey.size} 项，角色：${roleIdByKey.size} 个`)
console.log(`  超级管理员：${owner ? `${owner.username} (${owner.email})` : '未找到 ' + OWNER_EMAIL + ' 对应的小程序用户'}`)
console.log(`  已清理演示后台账号：${demoCount} 个，当前后台账号总数：${adminCount?.count}`)

await close()
