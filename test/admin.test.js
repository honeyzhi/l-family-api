import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

const PORT = 3997
const BASE = `http://127.0.0.1:${PORT}`
const DB_FILE = join(process.cwd(), 'data', `test-admin-${process.pid}.db`)

let child

async function request(path, { method = 'GET', token, body } = {}) {
  const headers = {}
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await res.json()
  return { status: res.status, json }
}

const get = (path, token) => request(path, { token })
const post = (path, body, token) => request(path, { method: 'POST', body, token })
const put = (path, body, token) => request(path, { method: 'PUT', body, token })
const del = (path, token) => request(path, { method: 'DELETE', token })

async function login(userName, password = '123456') {
  const { status, json } = await post('/api/admin/login', { userName, password })
  assert.equal(status, 200, `login ${userName} failed: ${JSON.stringify(json)}`)
  return json.data.token
}

function findNode(nodes, predicate) {
  for (const node of nodes) {
    if (predicate(node)) {
      return node
    }
    if (node.children) {
      const found = findNode(node.children, predicate)
      if (found) {
        return found
      }
    }
  }
  return null
}

const tokens = {}
const ids = {}

before(async () => {
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      DB_FILE,
      SUPABASE_DB_URL: '',
      DATABASE_URL: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`)
      if (res.ok) {
        return
      }
    }
    catch {
      // 等待服务启动
    }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error('API 服务未能启动')
})

after(() => {
  child?.kill()
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      rmSync(DB_FILE + suffix)
    }
    catch {
      // 文件不存在时忽略
    }
  }
})

describe('管理后台：登录与身份', () => {
  it('缺少参数 / 密码错误 / 账号禁用', async () => {
    const missing = await post('/api/admin/login', { userName: 'super', password: '' })
    assert.equal(missing.status, 400)

    const wrong = await post('/api/admin/login', { userName: 'super', password: 'wrong-pass' })
    assert.equal(wrong.status, 400)
    assert.equal(wrong.json.msg, '用户名或密码错误')

    const disabled = await post('/api/admin/login', { userName: 'tester', password: '123456' })
    assert.equal(disabled.status, 403)
    assert.match(disabled.json.msg, /禁用/)
  })

  it('未登录访问受保护接口返回 401', async () => {
    for (const path of ['/api/admin/user/info', '/api/admin/menus', '/api/admin/users', '/api/admin/roles', '/api/admin/menus/all', '/api/admin/dashboard/stats']) {
      const { status } = await get(path)
      assert.equal(status, 401, path)
    }
    const badToken = await get('/api/admin/user/info', 'not-a-real-token')
    assert.equal(badToken.status, 401)
  })

  it('super 登录并获取用户信息', async () => {
    const res = await post('/api/admin/login', { userName: 'super', password: '123456' })
    assert.equal(res.status, 200)
    assert.equal(typeof res.json.data.token, 'string')
    assert.equal(res.json.data.refreshToken, '')
    assert.equal(res.json.data.expiresIn, 7 * 24 * 3600)
    tokens.super = res.json.data.token

    const info = await get('/api/admin/user/info', tokens.super)
    assert.equal(info.status, 200)
    assert.equal(info.json.data.userName, 'super')
    assert.equal(info.json.data.nickName, '超级管理员')
    assert.deepEqual(info.json.data.roles, ['R_SUPER'])
    assert.equal(info.json.data.isSuper, true)
    assert.ok(info.json.data.pages.includes('User'))
    assert.ok(info.json.data.pages.includes('Role'))
    assert.ok(info.json.data.pages.includes('Menus'))
    assert.ok(info.json.data.buttons.includes('User:add'))
    assert.ok(info.json.data.buttons.includes('Role:permission'))
    assert.ok(info.json.data.buttons.includes('Menus:delete'))
    assert.ok(info.json.data.lastLoginTime)
  })

  it('登录后更新 lastLoginTime', async () => {
    const info = await get('/api/admin/user/info', tokens.super)
    assert.match(info.json.data.lastLoginTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })
})

describe('管理后台：菜单树与权限过滤', () => {
  it('super 获取完整路由菜单树', async () => {
    const { status, json } = await get('/api/admin/menus', tokens.super)
    assert.equal(status, 200)
    const roots = json.data
    assert.deepEqual(roots.map(item => item.name), ['Dashboard', 'Business', 'System', 'UserCenter'])

    const dashboard = roots[0]
    assert.equal(dashboard.path, '/dashboard')
    assert.equal(dashboard.component, '/index/index')
    assert.equal(dashboard.meta.title, 'menus.dashboard.title')
    assert.equal(dashboard.children.length, 1)
    const consoleMenu = dashboard.children[0]
    assert.equal(consoleMenu.name, 'Console')
    assert.equal(consoleMenu.path, 'console')
    assert.equal(consoleMenu.meta.fixedTab, true)
    assert.equal('children' in consoleMenu, false)

    const business = roots[1]
    assert.deepEqual(business.children.map(item => item.name), ['Items', 'Orders', 'Archive', 'AppUsers', 'Content', 'Messages', 'Reports'])

    const system = roots[2]
    assert.deepEqual(system.children.map(item => item.name), ['User', 'Role', 'Menus'])
    const userMenu = system.children[0]
    assert.equal(userMenu.path, 'user')
    assert.equal(userMenu.meta.keepAlive, true)
    assert.deepEqual(userMenu.meta.authList.map(item => item.authMark), ['add', 'edit', 'delete'])
    assert.deepEqual(userMenu.meta.authList.map(item => item.title), ['新增用户', '编辑用户', '删除用户'])
    assert.equal('children' in userMenu, false)

    const roleMenu = system.children[1]
    assert.deepEqual(roleMenu.meta.authList.map(item => item.authMark), ['add', 'edit', 'delete', 'permission'])

    const menusMenu = system.children[2]
    assert.deepEqual(menusMenu.meta.authList.map(item => item.authMark), ['add', 'edit', 'delete'])

    const userCenter = roots[3]
    assert.equal(userCenter.path, '/user-center')
    assert.equal(userCenter.meta.isHide, true)
    assert.equal(userCenter.meta.isHideTab, true)
  })

  it('admin 只能看到被授予的菜单与按钮', async () => {
    tokens.admin = await login('admin')
    const { json } = await get('/api/admin/menus', tokens.admin)
    const roots = json.data
    assert.deepEqual(roots.map(item => item.name), ['Dashboard', 'Business', 'System', 'UserCenter'])
    assert.deepEqual(roots[1].children.map(item => item.name), ['Items', 'Orders', 'Archive', 'AppUsers', 'Content', 'Messages', 'Reports'])
    const system = roots[2]
    assert.deepEqual(system.children.map(item => item.name), ['User', 'Role'])
    const userMenu = system.children[0]
    assert.deepEqual(userMenu.meta.authList.map(item => item.authMark), ['add', 'edit'])
    const roleMenu = system.children[1]
    assert.equal(roleMenu.meta.authList, undefined)

    const info = await get('/api/admin/user/info', tokens.admin)
    assert.deepEqual(info.json.data.roles, ['R_ADMIN'])
    assert.equal(info.json.data.isSuper, false)
    assert.ok(!info.json.data.buttons.includes('User:delete'))
    assert.ok(!info.json.data.pages.includes('Menus'))
  })

  it('user 只能看到控制台与个人中心', async () => {
    tokens.user = await login('user')
    const { json } = await get('/api/admin/menus', tokens.user)
    assert.deepEqual(json.data.map(item => item.name), ['Dashboard', 'UserCenter'])
    assert.deepEqual(json.data[0].children.map(item => item.name), ['Console'])
    const info = await get('/api/admin/user/info', tokens.user)
    assert.deepEqual(info.json.data.roles, ['R_USER'])
    assert.deepEqual(info.json.data.buttons, [])
  })

  it('接口级权限校验', async () => {
    // admin：可查看用户/角色列表、可新增用户，但无删除/角色写/菜单权限
    assert.equal((await get('/api/admin/users', tokens.admin)).status, 200)
    assert.equal((await get('/api/admin/roles', tokens.admin)).status, 200)
    assert.equal((await get('/api/admin/menus/all', tokens.admin)).status, 403)
    assert.equal((await post('/api/admin/roles', { roleName: 'x', roleCode: 'R_X' }, tokens.admin)).status, 403)
    assert.equal((await post('/api/admin/menus', { type: 'dir', name: 'X', path: '/x', title: 'X' }, tokens.admin)).status, 403)
    assert.equal((await del('/api/admin/users/4', tokens.admin)).status, 403)
    assert.equal((await put('/api/admin/roles/2/permissions', { menuIds: [] }, tokens.admin)).status, 403)

    // user：无任何管理页面权限
    assert.equal((await get('/api/admin/users', tokens.user)).status, 403)
    assert.equal((await get('/api/admin/roles', tokens.user)).status, 403)
    assert.equal((await get('/api/admin/menus/all', tokens.user)).status, 403)
    assert.equal((await post('/api/admin/users', { userName: 'hack' }, tokens.user)).status, 403)
    assert.equal((await get('/api/admin/dashboard/stats', tokens.user)).status, 200)
  })
})

describe('管理后台：用户管理', () => {
  it('分页与筛选', async () => {
    const list = await get('/api/admin/users?current=1&size=10', tokens.super)
    assert.equal(list.status, 200)
    assert.equal(list.json.data.total, 5)
    assert.equal(list.json.data.current, 1)
    assert.equal(list.json.data.size, 10)
    assert.deepEqual(list.json.data.records.map(item => item.userName), ['super', 'admin', 'operator', 'user', 'tester'])
    const superRecord = list.json.data.records[0]
    assert.deepEqual(superRecord.userRoles, ['R_SUPER'])
    assert.equal(superRecord.nickName, '超级管理员')
    assert.equal(superRecord.userGender, '男')
    assert.equal(superRecord.userPhone, '13800000001')
    assert.equal(superRecord.userEmail, 'super@l-family.local')
    assert.equal(superRecord.status, '1')
    assert.ok(Array.isArray(superRecord.roleIds) && superRecord.roleIds.length === 1)
    ids.roleSuper = superRecord.roleIds[0]

    const roles = await get('/api/admin/roles?current=1&size=10', tokens.super)
    const byCode = Object.fromEntries(roles.json.data.records.map(role => [role.roleCode, role.roleId]))
    ids.roleAdmin = byCode.R_ADMIN
    ids.roleUser = byCode.R_USER
    ids.roleSuper = byCode.R_SUPER

    const paged = await get('/api/admin/users?current=2&size=2', tokens.super)
    assert.equal(paged.json.data.records.length, 2)
    assert.deepEqual(paged.json.data.records.map(item => item.userName), ['operator', 'user'])

    const byName = await get('/api/admin/users?userName=ADMIN', tokens.super)
    assert.deepEqual(byName.json.data.records.map(item => item.userName), ['admin'])
    const byNick = await get('/api/admin/users?userName=运营', tokens.super)
    assert.deepEqual(byNick.json.data.records.map(item => item.userName), ['operator'])
    const byPhone = await get('/api/admin/users?userPhone=00000004', tokens.super)
    assert.deepEqual(byPhone.json.data.records.map(item => item.userName), ['user'])
    const byEmail = await get('/api/admin/users?userEmail=OPERATOR@', tokens.super)
    assert.deepEqual(byEmail.json.data.records.map(item => item.userName), ['operator'])
    const byStatus = await get('/api/admin/users?status=2', tokens.super)
    assert.deepEqual(byStatus.json.data.records.map(item => item.userName), ['tester'])
    const byGender = await get('/api/admin/users?userGender=女', tokens.super)
    assert.deepEqual(byGender.json.data.records.map(item => item.userName), ['admin', 'user'])
  })

  it('新增用户：校验与成功', async () => {
    const base = {
      userName: 'editor',
      nickName: '内容编辑',
      userGender: '女',
      userPhone: '13800000006',
      userEmail: 'editor@l-family.local',
      status: '1',
      roleIds: [ids.roleUser],
      password: 'abc123',
    }

    assert.equal((await post('/api/admin/users', { ...base, userName: 'ab' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, userName: '中文名' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, nickName: '' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, userPhone: '12345' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, userEmail: 'bad-email' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, userGender: '未知' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, status: '9' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, roleIds: [] }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, roleIds: [99999] }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/users', { ...base, password: '123' }, tokens.super)).status, 400)

    const created = await post('/api/admin/users', base, tokens.super)
    assert.equal(created.status, 200)
    assert.equal(created.json.data.userName, 'editor')
    assert.equal(created.json.data.nickName, '内容编辑')
    assert.deepEqual(created.json.data.userRoles, ['R_USER'])
    assert.deepEqual(created.json.data.roleIds, [ids.roleUser])
    ids.editor = created.json.data.id

    const duplicate = await post('/api/admin/users', base, tokens.super)
    assert.equal(duplicate.status, 409)

    tokens.editor = await login('editor', 'abc123')
    const info = await get('/api/admin/user/info', tokens.editor)
    assert.equal(info.json.data.userName, 'editor')
    assert.deepEqual(info.json.data.roles, ['R_USER'])
  })

  it('新增用户不传密码时使用默认密码 123456', async () => {
    const created = await post('/api/admin/users', {
      userName: 'default_pwd',
      nickName: '默认密码',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleUser],
    }, tokens.super)
    assert.equal(created.status, 200)
    const token = await login('default_pwd', '123456')
    assert.ok(token)
    assert.equal((await del(`/api/admin/users/${created.json.data.id}`, tokens.super)).status, 200)
  })

  it('admin 可以新增/编辑普通用户，但不能分配超级管理员角色', async () => {
    const created = await post('/api/admin/users', {
      userName: 'assistant',
      nickName: '助理',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleUser],
    }, tokens.admin)
    assert.equal(created.status, 200)
    ids.assistant = created.json.data.id

    const escalate = await post('/api/admin/users', {
      userName: 'escalate',
      nickName: '提权',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleSuper],
    }, tokens.admin)
    assert.equal(escalate.status, 403)

    const updated = await put(`/api/admin/users/${ids.assistant}`, {
      userName: 'assistant',
      nickName: '助理2',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleUser, ids.roleAdmin],
    }, tokens.admin)
    assert.equal(updated.status, 200)
    assert.deepEqual(updated.json.data.userRoles, ['R_ADMIN', 'R_USER'])

    // admin 不能编辑/删除超级管理员
    const editSuper = await put('/api/admin/users/1', {
      userName: 'super',
      nickName: '被篡改',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleSuper],
    }, tokens.admin)
    assert.equal(editSuper.status, 403)
    assert.equal((await del('/api/admin/users/1', tokens.admin)).status, 403)
  })

  it('编辑用户：资料、角色、密码与会话失效', async () => {
    const updated = await put(`/api/admin/users/${ids.editor}`, {
      userName: 'editor',
      nickName: '高级编辑',
      userGender: '男',
      userPhone: '13800000007',
      userEmail: 'editor2@l-family.local',
      status: '1',
      roleIds: [ids.roleAdmin],
    }, tokens.super)
    assert.equal(updated.status, 200)
    assert.equal(updated.json.data.nickName, '高级编辑')
    assert.deepEqual(updated.json.data.userRoles, ['R_ADMIN'])

    // 未修改密码时原密码仍可登录
    assert.ok(await login('editor', 'abc123'))

    // 重置密码后旧密码失效、旧会话失效
    const reset = await put(`/api/admin/users/${ids.editor}`, {
      userName: 'editor',
      nickName: '高级编辑',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleAdmin],
      password: 'newpass1',
    }, tokens.super)
    assert.equal(reset.status, 200)
    assert.equal((await get('/api/admin/user/info', tokens.editor)).status, 401)
    assert.equal((await post('/api/admin/login', { userName: 'editor', password: 'abc123' })).status, 400)
    tokens.editor = await login('editor', 'newpass1')

    // 用户名重复
    const duplicate = await put(`/api/admin/users/${ids.editor}`, {
      userName: 'admin',
      nickName: '高级编辑',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleAdmin],
    }, tokens.super)
    assert.equal(duplicate.status, 409)

    // 不存在的用户
    const missing = await put('/api/admin/users/99999', {
      userName: 'ghost',
      nickName: '幽灵',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleUser],
    }, tokens.super)
    assert.equal(missing.status, 404)
  })

  it('禁用用户后其登录会话立即失效', async () => {
    const created = await post('/api/admin/users', {
      userName: 'temp_user',
      nickName: '临时用户',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleUser],
    }, tokens.super)
    assert.equal(created.status, 200)
    const tempId = created.json.data.id
    const tempToken = await login('temp_user', '123456')

    const disabled = await put(`/api/admin/users/${tempId}`, {
      userName: 'temp_user',
      nickName: '临时用户',
      userGender: '男',
      status: '2',
      roleIds: [ids.roleUser],
    }, tokens.super)
    assert.equal(disabled.status, 200)
    assert.equal(disabled.json.data.status, '2')
    assert.equal((await get('/api/admin/user/info', tempToken)).status, 401)
    assert.equal((await post('/api/admin/login', { userName: 'temp_user', password: '123456' })).status, 403)

    assert.equal((await del(`/api/admin/users/${tempId}`, tokens.super)).status, 200)
  })

  it('自我保护：不能禁用/删除自己，不能移除自己的超级管理员角色', async () => {
    const disableSelf = await put('/api/admin/users/1', {
      userName: 'super',
      nickName: '超级管理员',
      userGender: '男',
      status: '2',
      roleIds: [ids.roleSuper],
    }, tokens.super)
    assert.equal(disableSelf.status, 400)
    assert.match(disableSelf.json.msg, /不能禁用当前登录账号/)

    const deleteSelf = await del('/api/admin/users/1', tokens.super)
    assert.equal(deleteSelf.status, 400)
    assert.match(deleteSelf.json.msg, /不能删除当前登录账号/)

    const removeSuperRole = await put('/api/admin/users/1', {
      userName: 'super',
      nickName: '超级管理员',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleAdmin],
    }, tokens.super)
    assert.equal(removeSuperRole.status, 400)
    assert.match(removeSuperRole.json.msg, /超级管理员角色/)
  })

  it('删除用户', async () => {
    const removed = await del(`/api/admin/users/${ids.editor}`, tokens.super)
    assert.equal(removed.status, 200)
    assert.equal((await get('/api/admin/user/info', tokens.editor)).status, 401)
    assert.equal((await del(`/api/admin/users/${ids.editor}`, tokens.super)).status, 404)
  })
})

describe('管理后台：角色与权限', () => {
  it('角色列表、筛选与下拉选项', async () => {
    const list = await get('/api/admin/roles?current=1&size=10', tokens.super)
    assert.equal(list.status, 200)
    assert.equal(list.json.data.total, 3)
    const [superRole, adminRole, userRole] = list.json.data.records
    assert.equal(superRole.roleCode, 'R_SUPER')
    assert.equal(superRole.roleName, '超级管理员')
    assert.equal(superRole.enabled, true)
    assert.equal(superRole.isSystem, true)
    assert.equal(superRole.userCount, 1)
    assert.equal(adminRole.roleCode, 'R_ADMIN')
    assert.equal(adminRole.isSystem, false)
    assert.equal(adminRole.userCount, 3)
    assert.equal(userRole.roleCode, 'R_USER')
    assert.equal(userRole.userCount, 3)
    assert.match(superRole.createTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)

    const byCode = await get('/api/admin/roles?roleCode=admin', tokens.super)
    assert.deepEqual(byCode.json.data.records.map(item => item.roleCode), ['R_ADMIN'])
    const byName = await get('/api/admin/roles?roleName=普通', tokens.super)
    assert.deepEqual(byName.json.data.records.map(item => item.roleCode), ['R_USER'])
    const byDesc = await get('/api/admin/roles?description=控制台', tokens.super)
    assert.deepEqual(byDesc.json.data.records.map(item => item.roleCode), ['R_USER'])
    const disabled = await get('/api/admin/roles?enabled=false', tokens.super)
    assert.equal(disabled.json.data.total, 0)

    const superOptions = await get('/api/admin/roles/options', tokens.super)
    assert.deepEqual(superOptions.json.data.map(item => item.roleCode), ['R_SUPER', 'R_ADMIN', 'R_USER'])
    const adminOptions = await get('/api/admin/roles/options', tokens.admin)
    assert.deepEqual(adminOptions.json.data.map(item => item.roleCode), ['R_ADMIN', 'R_USER'])
  })

  it('新增角色：校验、重复与成功', async () => {
    assert.equal((await post('/api/admin/roles', { roleName: '', roleCode: 'R_AUDIT' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/roles', { roleName: '审计员', roleCode: '1bad' }, tokens.super)).status, 400)
    assert.equal((await post('/api/admin/roles', { roleName: '审计员', roleCode: 'R_AUDIT', description: 'x'.repeat(201) }, tokens.super)).status, 400)

    const duplicateCode = await post('/api/admin/roles', { roleName: '另一个超管', roleCode: 'r_super' }, tokens.super)
    assert.equal(duplicateCode.status, 409)
    const duplicateName = await post('/api/admin/roles', { roleName: '管理员', roleCode: 'R_OTHER' }, tokens.super)
    assert.equal(duplicateName.status, 409)

    const created = await post('/api/admin/roles', {
      roleName: '审计员',
      roleCode: 'R_AUDIT',
      description: '只读审计',
      enabled: true,
    }, tokens.super)
    assert.equal(created.status, 200)
    assert.equal(created.json.data.roleCode, 'R_AUDIT')
    assert.equal(created.json.data.enabled, true)
    assert.equal(created.json.data.isSystem, false)
    assert.equal(created.json.data.userCount, 0)
    ids.roleAudit = created.json.data.roleId
  })

  it('编辑角色与系统角色保护', async () => {
    const updated = await put(`/api/admin/roles/${ids.roleAudit}`, {
      roleName: '审计专员',
      roleCode: 'R_AUDITOR',
      description: '只读审计角色',
      enabled: false,
    }, tokens.super)
    assert.equal(updated.status, 200)
    assert.equal(updated.json.data.roleName, '审计专员')
    assert.equal(updated.json.data.roleCode, 'R_AUDITOR')
    assert.equal(updated.json.data.enabled, false)

    const reenabled = await put(`/api/admin/roles/${ids.roleAudit}`, {
      roleName: '审计专员',
      roleCode: 'R_AUDITOR',
      description: '只读审计角色',
      enabled: true,
    }, tokens.super)
    assert.equal(reenabled.status, 200)
    assert.equal(reenabled.json.data.enabled, true)

    // 系统角色：不能改标识、不能禁用
    const changeCode = await put(`/api/admin/roles/${ids.roleSuper}`, {
      roleName: '超级管理员',
      roleCode: 'R_ROOT',
      description: 'x',
      enabled: true,
    }, tokens.super)
    assert.equal(changeCode.status, 400)
    const disableSuper = await put(`/api/admin/roles/${ids.roleSuper}`, {
      roleName: '超级管理员',
      roleCode: 'R_SUPER',
      description: 'x',
      enabled: false,
    }, tokens.super)
    assert.equal(disableSuper.status, 400)

    // 系统角色允许超管修改名称/描述
    const renameSuper = await put(`/api/admin/roles/${ids.roleSuper}`, {
      roleName: '超级管理员',
      roleCode: 'R_SUPER',
      description: '拥有系统全部权限，不可删除或禁用',
      enabled: true,
    }, tokens.super)
    assert.equal(renameSuper.status, 200)

    // 重复标识
    const duplicate = await put(`/api/admin/roles/${ids.roleAudit}`, {
      roleName: '审计专员',
      roleCode: 'R_ADMIN',
      description: '',
      enabled: true,
    }, tokens.super)
    assert.equal(duplicate.status, 409)

    assert.equal((await put('/api/admin/roles/99999', { roleName: 'x', roleCode: 'R_X' }, tokens.super)).status, 404)
  })

  it('角色权限查询与保存（自动补齐祖先节点）', async () => {
    const allMenus = await get('/api/admin/menus/all', tokens.super)
    assert.equal(allMenus.status, 200)
    const tree = allMenus.json.data
    assert.deepEqual(tree.map(item => item.name), ['Dashboard', 'Business', 'System', 'UserCenter'])
    const system = tree.find(item => item.name === 'System')
    assert.deepEqual(system.children.map(item => item.name), ['User', 'Role', 'Menus'])
    const userNode = system.children[0]
    assert.equal(userNode.type, 'menu')
    assert.equal(userNode.parentId, system.id)
    assert.equal(userNode.meta.enabled, true)
    assert.equal(userNode.meta.sort, 1)
    assert.ok(userNode.createTime && userNode.updateTime)
    assert.deepEqual(userNode.children.map(item => item.name), ['User_add', 'User_edit', 'User_delete'])
    assert.deepEqual(userNode.meta.authList.map(item => item.authMark), ['add', 'edit', 'delete'])
    assert.equal(userNode.meta.authList[0].enabled, true)
    ids.menuSystem = system.id
    ids.menuUser = userNode.id
    ids.menuUserAdd = userNode.children[0].id
    ids.menuUserEdit = userNode.children[1].id
    ids.menuRole = system.children[1].id
    ids.menuRolePermission = findNode(system.children[1].children, node => node.meta.authMark === 'permission').id
    ids.menuMenus = system.children[2].id

    const initial = await get(`/api/admin/roles/${ids.roleAudit}/permissions`, tokens.super)
    assert.equal(initial.status, 200)
    assert.deepEqual(initial.json.data.menuIds, [])
    assert.deepEqual(initial.json.data.checkedIds, [])

    const saved = await put(`/api/admin/roles/${ids.roleAudit}/permissions`, {
      menuIds: [ids.menuUserAdd, ids.menuRole],
    }, tokens.super)
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.json.data.menuIds, [ids.menuSystem, ids.menuUser, ids.menuUserAdd, ids.menuRole])
    assert.deepEqual(saved.json.data.checkedIds, saved.json.data.menuIds)

    const reloaded = await get(`/api/admin/roles/${ids.roleAudit}/permissions`, tokens.super)
    assert.deepEqual(reloaded.json.data.menuIds, saved.json.data.menuIds)
    assert.deepEqual(reloaded.json.data.checkedIds, saved.json.data.checkedIds)

    // 不存在的菜单
    assert.equal((await put(`/api/admin/roles/${ids.roleAudit}/permissions`, { menuIds: [99999] }, tokens.super)).status, 400)
    assert.equal((await put(`/api/admin/roles/${ids.roleAudit}/permissions`, { menuIds: 'x' }, tokens.super)).status, 400)
    // 超级管理员权限不可修改
    assert.equal((await put(`/api/admin/roles/${ids.roleSuper}/permissions`, { menuIds: [] }, tokens.super)).status, 400)
    assert.equal((await get('/api/admin/roles/99999/permissions', tokens.super)).status, 404)
  })

  it('自定义角色登录后按授权过滤菜单与接口', async () => {
    const created = await post('/api/admin/users', {
      userName: 'auditor',
      nickName: '审计员',
      userGender: '女',
      status: '1',
      roleIds: [ids.roleAudit],
    }, tokens.super)
    assert.equal(created.status, 200)
    ids.auditor = created.json.data.id
    tokens.auditor = await login('auditor', '123456')

    const menus = await get('/api/admin/menus', tokens.auditor)
    assert.deepEqual(menus.json.data.map(item => item.name), ['System'])
    assert.deepEqual(menus.json.data[0].children.map(item => item.name), ['User', 'Role'])
    const userMenu = menus.json.data[0].children[0]
    assert.deepEqual(userMenu.meta.authList.map(item => item.authMark), ['add'])
    assert.equal(menus.json.data[0].children[1].meta.authList, undefined)

    const info = await get('/api/admin/user/info', tokens.auditor)
    assert.deepEqual(info.json.data.roles, ['R_AUDITOR'])
    assert.deepEqual(info.json.data.pages.sort(), ['Role', 'User'])
    assert.deepEqual(info.json.data.buttons, ['User:add'])

    assert.equal((await get('/api/admin/users', tokens.auditor)).status, 200)
    assert.equal((await get('/api/admin/roles', tokens.auditor)).status, 200)
    assert.equal((await get('/api/admin/menus/all', tokens.auditor)).status, 403)
    assert.equal((await post('/api/admin/roles', { roleName: '新角色', roleCode: 'R_NEW' }, tokens.auditor)).status, 403)
    assert.equal((await get(`/api/admin/roles/${ids.roleAudit}/permissions`, tokens.auditor)).status, 403)
  })

  it('非超管分配权限时不能超出自身权限范围', async () => {
    const managerRole = await post('/api/admin/roles', {
      roleName: '权限管理员',
      roleCode: 'R_MANAGER',
      description: '可分配角色权限',
      enabled: true,
    }, tokens.super)
    assert.equal(managerRole.status, 200)
    ids.roleManager = managerRole.json.data.roleId

    const grant = await put(`/api/admin/roles/${ids.roleManager}/permissions`, {
      menuIds: [ids.menuRole, ids.menuRolePermission],
    }, tokens.super)
    assert.equal(grant.status, 200)

    const created = await post('/api/admin/users', {
      userName: 'manager',
      nickName: '权限管理员',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleManager],
    }, tokens.super)
    assert.equal(created.status, 200)
    ids.manager = created.json.data.id
    tokens.manager = await login('manager', '123456')

    // 可以查看完整菜单树（拥有 Role:permission）
    assert.equal((await get('/api/admin/menus/all', tokens.manager)).status, 200)
    // 不能授予自己没有的 User_add / Menus 页面
    const beyond = await put(`/api/admin/roles/${ids.roleAudit}/permissions`, {
      menuIds: [ids.menuUserAdd],
    }, tokens.manager)
    assert.equal(beyond.status, 403)
    const beyondMenus = await put(`/api/admin/roles/${ids.roleAudit}/permissions`, {
      menuIds: [ids.menuMenus],
    }, tokens.manager)
    assert.equal(beyondMenus.status, 403)
    // 授予自己已有的 Role 页面是允许的
    const within = await put(`/api/admin/roles/${ids.roleAudit}/permissions`, {
      menuIds: [ids.menuRole],
    }, tokens.manager)
    assert.equal(within.status, 200)
    assert.deepEqual(within.json.data.menuIds, [ids.menuSystem, ids.menuRole])
  })

  it('删除角色：有关联用户或系统角色时拒绝', async () => {
    const inUse = await del(`/api/admin/roles/${ids.roleAudit}`, tokens.super)
    assert.equal(inUse.status, 400)
    assert.match(inUse.json.msg, /还有 1 个用户/)

    const systemRole = await del(`/api/admin/roles/${ids.roleSuper}`, tokens.super)
    assert.equal(systemRole.status, 400)
    assert.match(systemRole.json.msg, /系统内置角色不可删除/)

    // 移除关联用户后可以删除
    assert.equal((await del(`/api/admin/users/${ids.auditor}`, tokens.super)).status, 200)
    const removed = await del(`/api/admin/roles/${ids.roleAudit}`, tokens.super)
    assert.equal(removed.status, 200)
    assert.equal((await get(`/api/admin/roles/${ids.roleAudit}/permissions`, tokens.super)).status, 404)
    assert.equal((await del(`/api/admin/roles/${ids.roleAudit}`, tokens.super)).status, 404)
  })
})

describe('管理后台：菜单管理', () => {
  it('新增目录 / 页面 / 按钮与校验', async () => {
    const dir = await post('/api/admin/menus', {
      type: 'dir',
      parentId: null,
      name: 'Report',
      path: '/report',
      component: '/whatever',
      title: '报表管理',
      icon: 'ri:bar-chart-line',
      sort: 4,
      enabled: true,
    }, tokens.super)
    assert.equal(dir.status, 200)
    assert.equal(dir.json.data.component, '/index/index')
    assert.equal(dir.json.data.type, 'dir')
    assert.equal(dir.json.data.parentId, null)
    ids.menuReport = dir.json.data.id

    const page = await post('/api/admin/menus', {
      type: 'menu',
      parentId: ids.menuReport,
      name: 'ReportSale',
      path: 'sale',
      component: '/report/sale',
      title: '销售报表',
      icon: 'ri:line-chart-line',
      sort: 1,
      keepAlive: true,
      enabled: true,
    }, tokens.super)
    assert.equal(page.status, 200)
    assert.equal(page.json.data.parentId, ids.menuReport)
    assert.equal(page.json.data.meta.keepAlive, true)
    ids.menuReportSale = page.json.data.id

    const button = await post('/api/admin/menus', {
      type: 'button',
      parentId: ids.menuReportSale,
      title: '导出报表',
      authMark: 'export',
      sort: 1,
      enabled: true,
    }, tokens.super)
    assert.equal(button.status, 200)
    assert.equal(button.json.data.name, 'ReportSale_export')
    assert.equal(button.json.data.meta.authMark, 'export')
    assert.equal(button.json.data.path, '')
    ids.menuReportExport = button.json.data.id

    // 重复权限标识 / 重复路由名称
    const dupMark = await post('/api/admin/menus', {
      type: 'button',
      parentId: ids.menuReportSale,
      title: '再次导出',
      authMark: 'export',
    }, tokens.super)
    assert.equal(dupMark.status, 409)
    const dupName = await post('/api/admin/menus', {
      type: 'dir',
      parentId: null,
      name: 'Report',
      path: '/report2',
      title: '重复目录',
    }, tokens.super)
    assert.equal(dupName.status, 409)

    // 各类非法输入
    const invalidPayloads = [
      { type: 'unknown', name: 'X1', path: '/x1', title: 'X' },
      { type: 'button', parentId: ids.menuReport, title: '按钮', authMark: 'x' },
      { type: 'menu', parentId: ids.menuUser, name: 'BadParent', path: 'bad', component: '/bad/page', title: 'X' },
      { type: 'menu', parentId: ids.menuReport, name: 'BadPath', path: '/sale', component: '/report/sale', title: 'X' },
      { type: 'dir', parentId: null, name: 'BadRoot', path: 'report', title: 'X' },
      { type: 'menu', parentId: ids.menuReport, name: 'BadComp', path: 'bad', component: '/index/index', title: 'X' },
      { type: 'menu', parentId: ids.menuReport, name: 'NoComp', path: 'nocomp', component: '', title: 'X' },
      { type: 'menu', parentId: ids.menuReport, name: '1bad', path: 'badname', component: '/report/bad', title: 'X' },
      { type: 'menu', parentId: ids.menuReport, name: 'NoTitle', path: 'notitle', component: '/report/notitle', title: '' },
      { type: 'menu', parentId: 99999, name: 'NoParent', path: 'noparent', component: '/report/noparent', title: 'X' },
      { type: 'button', parentId: ids.menuReportSale, title: '坏标识', authMark: '1bad' },
      { type: 'dir', parentId: null, name: 'BadSort', path: '/badsort', title: 'X', sort: 'abc' },
      { type: 'dir', parentId: null, name: 'BadLink', path: '/badlink', title: 'X', link: 'ftp://x' },
    ]
    for (const payload of invalidPayloads) {
      const res = await post('/api/admin/menus', payload, tokens.super)
      assert.equal(res.status, 400, `payload should be rejected: ${JSON.stringify(payload)} -> ${JSON.stringify(res.json)}`)
    }
  })

  it('编辑菜单：移动、改名、防循环', async () => {
    const renamed = await put(`/api/admin/menus/${ids.menuReportSale}`, {
      type: 'menu',
      parentId: ids.menuReport,
      name: 'ReportSale',
      path: 'sale',
      component: '/report/sale',
      title: '销售报表（新）',
      icon: 'ri:line-chart-line',
      sort: 2,
      keepAlive: true,
      enabled: true,
    }, tokens.super)
    assert.equal(renamed.status, 200)
    assert.equal(renamed.json.data.meta.title, '销售报表（新）')
    assert.equal(renamed.json.data.meta.sort, 2)

    // 不能移动到自身或后代下
    const toSelf = await put(`/api/admin/menus/${ids.menuReport}`, {
      type: 'dir',
      parentId: ids.menuReport,
      name: 'Report',
      path: '/report',
      title: '报表管理',
    }, tokens.super)
    assert.equal(toSelf.status, 400)
    const toDescendant = await put(`/api/admin/menus/${ids.menuReport}`, {
      type: 'dir',
      parentId: ids.menuReportSale,
      name: 'Report',
      path: '/report',
      title: '报表管理',
    }, tokens.super)
    assert.equal(toDescendant.status, 400)

    // 按钮改名（权限标识变更）
    const button = await put(`/api/admin/menus/${ids.menuReportExport}`, {
      type: 'button',
      parentId: ids.menuReportSale,
      title: '导出 Excel',
      authMark: 'export_excel',
      sort: 1,
      enabled: true,
    }, tokens.super)
    assert.equal(button.status, 200)
    assert.equal(button.json.data.name, 'ReportSale_export_excel')
    assert.equal(button.json.data.meta.authMark, 'export_excel')

    assert.equal((await put('/api/admin/menus/99999', { type: 'dir', name: 'Ghost', path: '/ghost', title: 'X' }, tokens.super)).status, 404)
  })

  it('禁用目录级联禁用后代，禁用父级时不能单独启用子级', async () => {
    const disableDir = await put(`/api/admin/menus/${ids.menuReport}`, {
      type: 'dir',
      parentId: null,
      name: 'Report',
      path: '/report',
      title: '报表管理',
      icon: 'ri:bar-chart-line',
      sort: 4,
      enabled: false,
    }, tokens.super)
    assert.equal(disableDir.status, 200)
    assert.equal(disableDir.json.data.meta.enabled, false)

    const tree = (await get('/api/admin/menus/all', tokens.super)).json.data
    const report = findNode(tree, node => node.id === ids.menuReport)
    assert.equal(report.meta.enabled, false)
    assert.equal(report.children[0].meta.enabled, false)
    assert.equal(report.children[0].children[0].meta.enabled, false)

    // 父级禁用时不能启用子级
    const enableChild = await put(`/api/admin/menus/${ids.menuReportSale}`, {
      type: 'menu',
      parentId: ids.menuReport,
      name: 'ReportSale',
      path: 'sale',
      component: '/report/sale',
      title: '销售报表（新）',
      sort: 2,
      enabled: true,
    }, tokens.super)
    assert.equal(enableChild.status, 400)

    // 重新启用目录、页面、按钮
    const enableDir = await put(`/api/admin/menus/${ids.menuReport}`, {
      type: 'dir',
      parentId: null,
      name: 'Report',
      path: '/report',
      title: '报表管理',
      icon: 'ri:bar-chart-line',
      sort: 4,
      enabled: true,
    }, tokens.super)
    assert.equal(enableDir.status, 200)
    const enablePage = await put(`/api/admin/menus/${ids.menuReportSale}`, {
      type: 'menu',
      parentId: ids.menuReport,
      name: 'ReportSale',
      path: 'sale',
      component: '/report/sale',
      title: '销售报表（新）',
      sort: 2,
      enabled: true,
    }, tokens.super)
    assert.equal(enablePage.status, 200)
    const enableButton = await put(`/api/admin/menus/${ids.menuReportExport}`, {
      type: 'button',
      parentId: ids.menuReportSale,
      title: '导出 Excel',
      authMark: 'export_excel',
      sort: 1,
      enabled: true,
    }, tokens.super)
    assert.equal(enableButton.status, 200)
  })

  it('新菜单授权后出现在对应用户的菜单树中', async () => {
    const role = await post('/api/admin/roles', {
      roleName: '报表查看员',
      roleCode: 'R_REPORT',
      description: '',
      enabled: true,
    }, tokens.super)
    assert.equal(role.status, 200)
    ids.roleReport = role.json.data.roleId

    const saved = await put(`/api/admin/roles/${ids.roleReport}/permissions`, {
      menuIds: [ids.menuReportExport],
    }, tokens.super)
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.json.data.menuIds, [ids.menuReport, ids.menuReportSale, ids.menuReportExport])
    assert.deepEqual(saved.json.data.checkedIds, saved.json.data.menuIds)

    const created = await post('/api/admin/users', {
      userName: 'reporter',
      nickName: '报表员',
      userGender: '男',
      status: '1',
      roleIds: [ids.roleReport],
    }, tokens.super)
    assert.equal(created.status, 200)
    ids.reporter = created.json.data.id
    tokens.reporter = await login('reporter', '123456')

    const menus = await get('/api/admin/menus', tokens.reporter)
    assert.deepEqual(menus.json.data.map(item => item.name), ['Report'])
    assert.equal(menus.json.data[0].path, '/report')
    assert.equal(menus.json.data[0].children[0].path, 'sale')
    assert.equal(menus.json.data[0].children[0].meta.title, '销售报表（新）')
    assert.deepEqual(menus.json.data[0].children[0].meta.authList.map(item => item.authMark), ['export_excel'])

    // 禁用按钮后该按钮不再出现在菜单树与权限集合中
    await put(`/api/admin/menus/${ids.menuReportExport}`, {
      type: 'button',
      parentId: ids.menuReportSale,
      title: '导出 Excel',
      authMark: 'export_excel',
      sort: 1,
      enabled: false,
    }, tokens.super)
    const info = await get('/api/admin/user/info', tokens.reporter)
    assert.deepEqual(info.json.data.buttons, [])
    const menusAfter = await get('/api/admin/menus', tokens.reporter)
    assert.equal(menusAfter.json.data[0].children[0].meta.authList, undefined)
  })

  it('删除目录级联删除后代与角色授权关系', async () => {
    const removed = await del(`/api/admin/menus/${ids.menuReport}`, tokens.super)
    assert.equal(removed.status, 200)

    const tree = (await get('/api/admin/menus/all', tokens.super)).json.data
    assert.equal(findNode(tree, node => node.id === ids.menuReport), null)
    assert.equal(findNode(tree, node => node.id === ids.menuReportSale), null)
    assert.equal(findNode(tree, node => node.id === ids.menuReportExport), null)

    const perms = await get(`/api/admin/roles/${ids.roleReport}/permissions`, tokens.super)
    assert.deepEqual(perms.json.data.menuIds, [])
    assert.deepEqual(perms.json.data.checkedIds, [])

    const menus = await get('/api/admin/menus', tokens.reporter)
    assert.deepEqual(menus.json.data, [])

    assert.equal((await del(`/api/admin/menus/${ids.menuReport}`, tokens.super)).status, 404)
  })
})

describe('管理后台：个人中心与安全', () => {
  it('修改个人资料', async () => {
    tokens.operator = await login('operator')
    const updated = await put('/api/admin/user/profile', {
      nickName: '运营专员2',
      email: 'operator2@l-family.local',
      phone: '13800000009',
      gender: '女',
    }, tokens.operator)
    assert.equal(updated.status, 200)
    assert.equal(updated.json.data.nickName, '运营专员2')
    assert.equal(updated.json.data.email, 'operator2@l-family.local')
    assert.equal(updated.json.data.phone, '13800000009')
    assert.equal(updated.json.data.gender, '女')
    assert.deepEqual(updated.json.data.roles, ['R_ADMIN'])

    assert.equal((await put('/api/admin/user/profile', { nickName: '' }, tokens.operator)).status, 400)
    assert.equal((await put('/api/admin/user/profile', { email: 'bad' }, tokens.operator)).status, 400)
    assert.equal((await put('/api/admin/user/profile', { phone: '123' }, tokens.operator)).status, 400)
    assert.equal((await put('/api/admin/user/profile', { gender: '未知' }, tokens.operator)).status, 400)
  })

  it('修改自己的密码', async () => {
    const wrongOld = await put('/api/admin/user/password', { oldPassword: 'wrong', newPassword: 'newpass2' }, tokens.operator)
    assert.equal(wrongOld.status, 400)
    assert.equal(wrongOld.json.msg, '原密码不正确')

    const tooShort = await put('/api/admin/user/password', { oldPassword: '123456', newPassword: '123' }, tokens.operator)
    assert.equal(tooShort.status, 400)
    const same = await put('/api/admin/user/password', { oldPassword: '123456', newPassword: '123456' }, tokens.operator)
    assert.equal(same.status, 400)

    // 另一个设备上的会话
    const otherSession = await login('operator')
    const changed = await put('/api/admin/user/password', { oldPassword: '123456', newPassword: 'newpass2' }, tokens.operator)
    assert.equal(changed.status, 200)
    // 当前会话保留，其他会话失效
    assert.equal((await get('/api/admin/user/info', tokens.operator)).status, 200)
    assert.equal((await get('/api/admin/user/info', otherSession)).status, 401)
    assert.equal((await post('/api/admin/login', { userName: 'operator', password: '123456' })).status, 400)
    assert.ok(await login('operator', 'newpass2'))
  })

  it('退出登录后 token 失效', async () => {
    const token = await login('admin')
    assert.equal((await get('/api/admin/user/info', token)).status, 200)
    const logout = await post('/api/admin/logout', {}, token)
    assert.equal(logout.status, 200)
    assert.equal((await get('/api/admin/user/info', token)).status, 401)
  })

  it('控制台统计返回真实数据', async () => {
    const { status, json } = await get('/api/admin/dashboard/stats', tokens.super)
    assert.equal(status, 200)
    const data = json.data
    assert.equal(data.adminCount, 8)
    assert.equal(data.roleCount, 5)
    assert.equal(data.menuCount, 31)
    assert.equal(data.appUserCount, 1)
    assert.equal(data.itemCount, 68)
    assert.equal(data.orderCount, 5)
    assert.equal(data.postCount, 9)
    assert.equal(data.system.dialect, 'sqlite')
    assert.equal(data.roleDistribution.length, 5)
    const superRole = data.roleDistribution.find(item => item.roleCode === 'R_SUPER')
    assert.equal(superRole.userCount, 1)
    assert.equal(superRole.enabled, true)
    assert.equal(data.recentAdmins.length, 8)
    assert.equal(data.recentAdmins[0].userName, 'super')
    assert.deepEqual(data.recentAdmins[0].roles, ['R_SUPER'])
    assert.equal(data.recentAppUsers.length, 1)
    assert.equal(data.recentAppUsers[0].userName, 'demo')
  })

  it('登录失败次数过多触发限流（429）', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await post('/api/admin/login', { userName: 'user', password: 'wrong-password' })
      assert.equal(res.status, 400, `attempt ${i + 1}`)
    }
    const blocked = await post('/api/admin/login', { userName: 'user', password: 'wrong-password' })
    assert.equal(blocked.status, 429)
    // 限流期间即使密码正确也会被拒绝
    const blockedCorrect = await post('/api/admin/login', { userName: 'user', password: '123456' })
    assert.equal(blockedCorrect.status, 429)
    // 其他用户名不受影响
    assert.ok(await login('super'))
  })

  it('忘记密码：邮箱验证码重置后台密码', async () => {
    const email = 'operator2@l-family.local'
    const unknown = await post('/api/admin/forgot-password/send-code', { email: 'nobody@example.com' })
    assert.equal(unknown.status, 404)

    const sent = await post('/api/admin/forgot-password/send-code', { email })
    assert.equal(sent.status, 200)
    assert.equal(sent.json.data.demo, true)
    const code = sent.json.data.code

    const badCode = await post('/api/admin/forgot-password/reset', {
      email,
      code: '000000',
      newPassword: 'resetpass88',
    })
    assert.equal(badCode.status, 400)

    const oldSession = await login('operator', 'newpass2')
    const reset = await post('/api/admin/forgot-password/reset', {
      email,
      code,
      newPassword: 'resetpass88',
    })
    assert.equal(reset.status, 200)
    assert.equal((await get('/api/admin/user/info', oldSession)).status, 401)
    assert.equal((await post('/api/admin/login', { userName: 'operator', password: 'newpass2' })).status, 400)
    assert.ok(await login('operator', 'resetpass88'))
  })

  it('前后台头像与昵称自动同步', async () => {
    const appLogin = await post('/api/auth/login', {
      email: 'demo@l-family.example',
      password: '123456',
    })
    assert.equal(appLogin.status, 200)
    const appToken = appLogin.json.data.token

    // 模拟同一邮箱同时登录小程序与后台
    const bind = await put('/api/admin/user/profile', { email: 'demo@l-family.example' }, tokens.super)
    assert.equal(bind.status, 200)

    const appAvatar = '/static/images/lf/avatar-fan.svg'
    const profile = await put('/api/profile', { name: '同步昵称', avatar: appAvatar }, appToken)
    assert.equal(profile.status, 200)
    const adminInfo = await get('/api/admin/user/info', tokens.super)
    assert.equal(adminInfo.json.data.avatar, appAvatar)
    assert.equal(adminInfo.json.data.nickName, '同步昵称')

    // 后台保存 base64 / 长地址头像（不再受 500 字符限制），并同步回小程序
    const adminAvatar = 'data:image/jpeg;base64,' + 'A'.repeat(1200)
    const adminProfile = await put(
      '/api/admin/user/profile',
      { nickName: '后台昵称', avatar: adminAvatar },
      tokens.super,
    )
    assert.equal(adminProfile.status, 200)
    const appMe = await get('/api/auth/me', appToken)
    assert.equal(appMe.json.data.avatar, adminAvatar)
    assert.equal(appMe.json.data.name, '后台昵称')
  })

  it('管理端新增、审计日志、CSV 导出与举报审核', async () => {
    const token = await login('super')
    const item = await post('/api/admin/items', {
      title: '后台新建商品', cat: 'miniteen', price: 99, attrs: { member: '尹净汉' },
    }, token)
    assert.equal(item.status, 201)
    assert.equal(item.json.data.cat, 'miniteen')

    const card = await post('/api/admin/archive-cards', {
      catalogId: 'k001', ownerId: 1, state: 'duplicate',
    }, token)
    assert.equal(card.status, 201)
    assert.equal(card.json.data.catalogId, 'k001')

    const logs = await get('/api/admin/audit-logs?size=20', token)
    assert.equal(logs.status, 200)
    assert.ok(logs.json.data.records.some(row => row.action === '创建商品'))

    const csv = await fetch(`${BASE}/api/admin/export/items.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    assert.equal(csv.status, 200)
    assert.ok((await csv.text()).includes('后台新建商品'))

    const report = await post('/api/reports', {
      targetType: 'posts', targetId: '1', reason: '广告内容',
    })
    assert.equal(report.status, 201)
    const reportId = report.json.data.id
    const list = await get('/api/admin/reports', token)
    assert.ok(list.json.data.records.some(row => row.id === reportId))
    const reviewed = await put(`/api/admin/reports/${reportId}`, { status: 'approved' }, token)
    assert.equal(reviewed.status, 200)
    assert.equal(reviewed.json.data.status, 'approved')
  })
})
