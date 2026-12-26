import { all, get, run, transaction } from '../db.js'
import { hashPassword } from './security.js'

/** 小程序真实注册用户，自动提升为后台超级管理员 */
export const OWNER_EMAIL = '2969768753@qq.com'

/** 后台初始菜单：与 L-FAMILY 小程序真实业务对齐，title 使用前端 i18n key，按钮使用中文标题 */
export const MENUS = [
  // 仪表盘
  { key: 'Dashboard', parentKey: null, type: 'dir', name: 'Dashboard', path: '/dashboard', component: '/index/index', title: 'menus.dashboard.title', icon: 'ri:pie-chart-line', sort: 1 },
  { key: 'Console', parentKey: 'Dashboard', type: 'menu', name: 'Console', path: 'console', component: '/dashboard/console', title: 'menus.dashboard.console', icon: 'ri:home-smile-2-line', sort: 1, fixedTab: true },

  // L-FAMILY 业务管理
  { key: 'Business', parentKey: null, type: 'dir', name: 'Business', path: '/business', component: '/index/index', title: 'menus.business.title', icon: 'ri:shopping-bag-3-line', sort: 2 },
  { key: 'Items', parentKey: 'Business', type: 'menu', name: 'Items', path: 'items', component: '/business/items', title: 'menus.business.items', icon: 'ri:price-tag-3-line', sort: 1, keepAlive: true },
  { key: 'Items_edit', parentKey: 'Items', type: 'button', name: 'Items_edit', title: '编辑商品', authMark: 'edit', sort: 1 },
  { key: 'Items_delete', parentKey: 'Items', type: 'button', name: 'Items_delete', title: '删除商品', authMark: 'delete', sort: 2 },
  { key: 'Orders', parentKey: 'Business', type: 'menu', name: 'Orders', path: 'orders', component: '/business/orders', title: 'menus.business.orders', icon: 'ri:file-list-3-line', sort: 2, keepAlive: true },
  { key: 'Orders_edit', parentKey: 'Orders', type: 'button', name: 'Orders_edit', title: '更新订单状态', authMark: 'edit', sort: 1 },
  { key: 'Archive', parentKey: 'Business', type: 'menu', name: 'Archive', path: 'archive', component: '/business/archive', title: 'menus.business.archive', icon: 'ri:bookmark-3-line', sort: 3, keepAlive: true },
  { key: 'Archive_edit', parentKey: 'Archive', type: 'button', name: 'Archive_edit', title: '修改收藏状态', authMark: 'edit', sort: 1 },
  { key: 'AppUsers', parentKey: 'Business', type: 'menu', name: 'AppUsers', path: 'app-users', component: '/business/app-users', title: 'menus.business.appUsers', icon: 'ri:group-line', sort: 4, keepAlive: true },
  { key: 'Content', parentKey: 'Business', type: 'menu', name: 'Content', path: 'content', component: '/business/content', title: 'menus.business.content', icon: 'ri:chat-3-line', sort: 5, keepAlive: true },
  { key: 'Content_delete', parentKey: 'Content', type: 'button', name: 'Content_delete', title: '删除内容', authMark: 'delete', sort: 1 },
  { key: 'Messages', parentKey: 'Business', type: 'menu', name: 'Messages', path: 'messages', component: '/business/messages', title: 'menus.business.messages', icon: 'ri:message-3-line', sort: 6, keepAlive: true },
  { key: 'Reports', parentKey: 'Business', type: 'menu', name: 'Reports', path: 'reports', component: '/business/reports', title: 'menus.business.reports', icon: 'ri:flag-line', sort: 7, keepAlive: true },
  { key: 'Reports_edit', parentKey: 'Reports', type: 'button', name: 'Reports_edit', title: '审核举报', authMark: 'edit', sort: 1 },

  // 系统管理
  { key: 'System', parentKey: null, type: 'dir', name: 'System', path: '/system', component: '/index/index', title: 'menus.system.title', icon: 'ri:user-3-line', sort: 3 },
  { key: 'User', parentKey: 'System', type: 'menu', name: 'User', path: 'user', component: '/system/user', title: 'menus.system.user', icon: 'ri:user-line', sort: 1, keepAlive: true },
  { key: 'User_add', parentKey: 'User', type: 'button', name: 'User_add', title: '新增用户', authMark: 'add', sort: 1 },
  { key: 'User_edit', parentKey: 'User', type: 'button', name: 'User_edit', title: '编辑用户', authMark: 'edit', sort: 2 },
  { key: 'User_delete', parentKey: 'User', type: 'button', name: 'User_delete', title: '删除用户', authMark: 'delete', sort: 3 },
  { key: 'Role', parentKey: 'System', type: 'menu', name: 'Role', path: 'role', component: '/system/role', title: 'menus.system.role', icon: 'ri:user-settings-line', sort: 2, keepAlive: true },
  { key: 'Role_add', parentKey: 'Role', type: 'button', name: 'Role_add', title: '新增角色', authMark: 'add', sort: 1 },
  { key: 'Role_edit', parentKey: 'Role', type: 'button', name: 'Role_edit', title: '编辑角色', authMark: 'edit', sort: 2 },
  { key: 'Role_delete', parentKey: 'Role', type: 'button', name: 'Role_delete', title: '删除角色', authMark: 'delete', sort: 3 },
  { key: 'Role_permission', parentKey: 'Role', type: 'button', name: 'Role_permission', title: '分配权限', authMark: 'permission', sort: 4 },
  { key: 'Menus', parentKey: 'System', type: 'menu', name: 'Menus', path: 'menu', component: '/system/menu', title: 'menus.system.menu', icon: 'ri:menu-line', sort: 3, keepAlive: true },
  { key: 'Menus_add', parentKey: 'Menus', type: 'button', name: 'Menus_add', title: '新增菜单', authMark: 'add', sort: 1 },
  { key: 'Menus_edit', parentKey: 'Menus', type: 'button', name: 'Menus_edit', title: '编辑菜单', authMark: 'edit', sort: 2 },
  { key: 'Menus_delete', parentKey: 'Menus', type: 'button', name: 'Menus_delete', title: '删除菜单', authMark: 'delete', sort: 3 },

  // 个人中心（隐藏页面，不显示在侧边栏）
  { key: 'UserCenter', parentKey: null, type: 'menu', name: 'UserCenter', path: '/user-center', component: '/system/user-center', title: 'menus.system.userCenter', icon: 'ri:user-line', sort: 4, isHide: true, isHideTab: true, keepAlive: true },
]

export const ROLES = [
  {
    key: 'R_SUPER',
    roleName: '超级管理员',
    roleCode: 'R_SUPER',
    description: '拥有系统全部权限，不可删除或禁用',
    enabled: 1,
    isSystem: 1,
    menuKeys: MENUS.map(menu => menu.key),
  },
  {
    key: 'R_ADMIN',
    roleName: '管理员',
    roleCode: 'R_ADMIN',
    description: '可管理商品、订单、图鉴、内容与后台用户，无角色/菜单管理权限',
    enabled: 1,
    isSystem: 0,
    menuKeys: [
      'Dashboard', 'Console',
      'Business', 'Items', 'Items_edit', 'Orders', 'Orders_edit', 'Archive', 'Archive_edit',
      'AppUsers', 'Content', 'Content_delete', 'Messages', 'Reports', 'Reports_edit',
      'System', 'User', 'User_add', 'User_edit', 'Role', 'UserCenter',
    ],
  },
  {
    key: 'R_USER',
    roleName: '普通用户',
    roleCode: 'R_USER',
    description: '仅可访问控制台与个人中心',
    enabled: 1,
    isSystem: 0,
    menuKeys: ['Dashboard', 'Console', 'UserCenter'],
  },
]

/** 仅用于空库/测试环境的演示后台账号；真实库会自动改由小程序注册用户担任超级管理员 */
const USERS = [
  { username: 'super', name: '超级管理员', email: 'super@l-family.local', phone: '13800000001', gender: '男', roleKey: 'R_SUPER', status: '1' },
  { username: 'admin', name: '管理员', email: 'admin@l-family.local', phone: '13800000002', gender: '女', roleKey: 'R_ADMIN', status: '1' },
  { username: 'operator', name: '运营专员', email: 'operator@l-family.local', phone: '13800000003', gender: '男', roleKey: 'R_ADMIN', status: '1' },
  { username: 'user', name: '普通用户', email: 'user@l-family.local', phone: '13800000004', gender: '女', roleKey: 'R_USER', status: '1' },
  { username: 'tester', name: '测试账号', email: 'tester@l-family.local', phone: '13800000005', gender: '男', roleKey: 'R_USER', status: '2' },
]

export const DEFAULT_ADMIN_PASSWORD = '123456'

/** 插入菜单与角色授权（在事务内调用） */
async function insertMenusAndRoles(now) {
  const menuIdByKey = new Map()
  for (const menu of MENUS) {
    const parentId = menu.parentKey ? menuIdByKey.get(menu.parentKey) : null
    const result = await run(
      `INSERT INTO admin_menus
         (parent_id, type, name, path, component, title, icon, auth_mark, sort,
          is_hide, is_hide_tab, keep_alive, fixed_tab, link, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      parentId,
      menu.type,
      menu.name,
      menu.path || '',
      menu.component || '',
      menu.title,
      menu.icon || '',
      menu.authMark || '',
      menu.sort || 0,
      menu.isHide ? 1 : 0,
      menu.isHideTab ? 1 : 0,
      menu.keepAlive ? 1 : 0,
      menu.fixedTab ? 1 : 0,
      menu.link || '',
      1,
      now,
      now,
    )
    menuIdByKey.set(menu.key, Number(result.lastInsertRowid))
  }

  const roleIdByKey = new Map()
  for (const role of ROLES) {
    const result = await run(
      `INSERT INTO admin_roles (role_name, role_code, description, enabled, is_system, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      role.roleName,
      role.roleCode,
      role.description,
      role.enabled,
      role.isSystem,
      now,
      now,
    )
    const roleId = Number(result.lastInsertRowid)
    roleIdByKey.set(role.key, roleId)

    for (const menuKey of role.menuKeys) {
      const menuId = menuIdByKey.get(menuKey)
      if (menuId) {
        await run('INSERT INTO admin_role_menus (role_id, menu_id) VALUES (?, ?)', roleId, menuId)
      }
    }
  }
  return { menuIdByKey, roleIdByKey }
}

/**
 * 将小程序真实注册用户同步为后台超级管理员：
 * - 密码沿用小程序注册密码（同账号同密码）
 * - 始终绑定 R_SUPER 且保持启用
 */
export async function ensureOwnerAdmin() {
  const owner = await get('SELECT * FROM users WHERE email = ?', OWNER_EMAIL)
  if (!owner) {
    return null
  }

  const now = new Date().toISOString()
  // 小程序侧已升级为 scrypt 哈希时直接复用，避免二次哈希导致后台密码失效
  const ownerPasswordHash = String(owner.password || '').startsWith('scrypt$')
    ? owner.password
    : hashPassword(owner.password)
  const superRole = await get('SELECT id FROM admin_roles WHERE role_code = ?', 'R_SUPER')
  if (!superRole) {
    return null
  }

  let admin = await get('SELECT * FROM admin_users WHERE username = ? OR email = ?', owner.username, OWNER_EMAIL)
  if (admin) {
    await run(
      `UPDATE admin_users
       SET username = ?, password_hash = ?, name = ?, email = ?, avatar = ?, status = '1', updated_at = ?
       WHERE id = ?`,
      owner.username,
      ownerPasswordHash,
      owner.name || owner.username,
      OWNER_EMAIL,
      owner.avatar || '',
      now,
      admin.id,
    )
  }
  else {
    const result = await run(
      `INSERT INTO admin_users
         (username, password_hash, name, email, phone, gender, avatar, status, last_login_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, '1', NULL, ?, ?) RETURNING id`,
      owner.username,
      ownerPasswordHash,
      owner.name || owner.username,
      OWNER_EMAIL,
      owner.phone || null,
      '男',
      owner.avatar || '',
      now,
      now,
    )
    admin = { id: Number(result.lastInsertRowid) }
  }

  const bound = await get(
    'SELECT 1 AS ok FROM admin_user_roles WHERE user_id = ? AND role_id = ?',
    admin.id,
    superRole.id,
  )
  if (!bound) {
    await run('INSERT INTO admin_user_roles (user_id, role_id) VALUES (?, ?)', admin.id, superRole.id)
  }
  return { id: Number(admin.id), username: owner.username, email: OWNER_EMAIL }
}

/**
 * 后台 RBAC 初始数据：
 * - 菜单/角色为空时写入对齐小程序的真实菜单
 * - admin_users 为空时，优先把真实小程序用户设为超级管理员；没有真实用户才写演示账号（供测试）
 */
export async function seedAdminIfEmpty() {
  const menuRow = await get('SELECT COUNT(*) AS count FROM admin_menus')
  const roleRow = await get('SELECT COUNT(*) AS count FROM admin_roles')
  const adminRow = await get('SELECT COUNT(*) AS count FROM admin_users')

  if (Number(menuRow.count) === 0 || Number(roleRow.count) === 0) {
    await transaction(async () => {
      const now = new Date().toISOString()
      await run('DELETE FROM admin_role_menus')
      await run('DELETE FROM admin_menus')
      await run('DELETE FROM admin_roles')
      await insertMenusAndRoles(now)
    })
  }

  const owner = await ensureOwnerAdmin()
  if (Number(adminRow.count) > 0) {
    return Boolean(owner)
  }

  // 空库且没有真实小程序用户：写入演示账号，保证集成测试可运行
  if (owner) {
    return true
  }

  await transaction(async () => {
    const now = new Date().toISOString()
    const roleRows = await all('SELECT id, role_code FROM admin_roles')
    const roleIdByCode = new Map(roleRows.map(row => [row.role_code, Number(row.id)]))
    const passwordHash = hashPassword(DEFAULT_ADMIN_PASSWORD)
    for (const user of USERS) {
      const result = await run(
        `INSERT INTO admin_users
           (username, password_hash, name, email, phone, gender, avatar, status, last_login_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        user.username,
        passwordHash,
        user.name,
        user.email,
        user.phone,
        user.gender,
        '',
        user.status,
        null,
        now,
        now,
      )
      await run(
        'INSERT INTO admin_user_roles (user_id, role_id) VALUES (?, ?)',
        Number(result.lastInsertRowid),
        roleIdByCode.get(user.roleKey),
      )
    }
  })
  return true
}

/** 将已有数据库的菜单/角色同步为最新版本（保留后台账号与授权之外的业务数据） */
export async function syncAdminMenus() {
  return transaction(async () => {
    const now = new Date().toISOString()
    await run('DELETE FROM admin_role_menus')
    await run('DELETE FROM admin_menus')
    await run('DELETE FROM admin_roles')
    return insertMenusAndRoles(now)
  })
}
