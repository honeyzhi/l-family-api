import { requireAdmin } from '../admin/auth.js'
import { buildFullMenuTree, buildUserMenuTree, collectSubtreeIds, listAllMenus } from '../admin/menus.js'
import { all, get, run, transaction } from '../db.js'
import { BadRequestError, ConflictError, fail, ok, readJson } from '../response.js'

const TYPES = ['dir', 'menu', 'button']
const NAME_RE = /^[A-Za-z][A-Za-z0-9_]{1,39}$/
const AUTH_MARK_RE = /^[A-Za-z][A-Za-z0-9_]{0,29}$/
const ROOT_PATH_RE = /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/
const CHILD_PATH_RE = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/
const COMPONENT_RE = /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/

function parseId(value) {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new BadRequestError('参数 id 不正确')
  }
  return id
}

function toFlag(value, fallback = 0) {
  if (value === undefined || value === null || value === '') {
    return fallback
  }
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0
}

function findNode(nodes, id) {
  for (const node of nodes) {
    if (Number(node.id) === Number(id)) {
      return node
    }
    if (node.children) {
      const found = findNode(node.children, id)
      if (found) {
        return found
      }
    }
  }
  return null
}

/**
 * 校验并归一化菜单表单。
 * @param {object} body 请求体
 * @param {object} context { rows, existing }
 */
function normalizeMenuPayload(body, { rows, existing = null }) {
  const type = String(body.type ?? existing?.type ?? '').trim()
  if (!TYPES.includes(type)) {
    throw new BadRequestError('菜单类型不正确')
  }

  // 上级节点
  const rawParentId = body.parentId !== undefined ? body.parentId : existing?.parent_id
  let parentId = null
  if (rawParentId !== null && rawParentId !== undefined && rawParentId !== '' && Number(rawParentId) !== 0) {
    parentId = Number(rawParentId)
    if (!Number.isInteger(parentId) || parentId <= 0) {
      throw new BadRequestError('上级菜单不正确')
    }
  }
  const parent = parentId === null ? null : rows.find(row => Number(row.id) === parentId)
  if (parentId !== null && !parent) {
    throw new BadRequestError('上级菜单不存在')
  }

  if (type === 'button') {
    if (!parent || parent.type !== 'menu') {
      throw new BadRequestError('按钮只能挂在页面菜单下')
    }
  }
  else if (parent && parent.type !== 'dir') {
    throw new BadRequestError('目录和页面只能挂在根节点或目录下')
  }

  // 编辑时不能把节点移动到自己或自己的后代下
  if (existing && parentId !== null) {
    const subtreeIds = collectSubtreeIds(rows, existing.id)
    if (subtreeIds.includes(parentId)) {
      throw new BadRequestError('不能将菜单移动到自身或其子节点下')
    }
  }

  const title = String(body.title ?? '').trim()
  if (!title) {
    throw new BadRequestError('请填写菜单名称')
  }
  if (title.length > 30) {
    throw new BadRequestError('菜单名称最多 30 个字')
  }

  const icon = type === 'button' ? '' : String(body.icon ?? '').trim()
  if (icon.length > 60) {
    throw new BadRequestError('图标名称过长')
  }

  const link = type === 'button' ? '' : String(body.link ?? '').trim()
  if (link && !/^https?:\/\//i.test(link)) {
    throw new BadRequestError('外链地址需以 http:// 或 https:// 开头')
  }
  if (link.length > 300) {
    throw new BadRequestError('外链地址过长')
  }

  const rawSort = body.sort !== undefined ? body.sort : (existing?.sort ?? 0)
  const sort = Number(rawSort === '' || rawSort === null ? 0 : rawSort)
  if (!Number.isFinite(sort) || !Number.isInteger(sort)) {
    throw new BadRequestError('排序值需为整数')
  }
  if (sort < -9999 || sort > 9999) {
    throw new BadRequestError('排序值需在 -9999 到 9999 之间')
  }

  const enabled = toFlag(body.enabled, existing ? Number(existing.enabled) : 1)
  if (enabled === 1 && parent && Number(parent.enabled) !== 1) {
    throw new BadRequestError('上级菜单已禁用，请先启用上级菜单')
  }

  let name = ''
  let path = ''
  let component = ''
  let authMark = ''
  let isHide = 0
  let isHideTab = 0
  let keepAlive = 0
  let fixedTab = 0

  if (type === 'button') {
    authMark = String(body.authMark ?? '').trim()
    if (!AUTH_MARK_RE.test(authMark)) {
      throw new BadRequestError('权限标识需以字母开头，由 1-30 位字母、数字或下划线组成')
    }
    name = `${parent.name}_${authMark}`

    const duplicateMark = rows.find(row =>
      row.type === 'button'
      && Number(row.parent_id) === Number(parent.id)
      && row.auth_mark === authMark
      && (!existing || Number(row.id) !== Number(existing.id)),
    )
    if (duplicateMark) {
      throw new ConflictError('该页面下已存在相同的权限标识')
    }
  }
  else {
    name = String(body.name ?? '').trim()
    if (!NAME_RE.test(name)) {
      throw new BadRequestError('路由名称需以字母开头，由 2-40 位字母、数字或下划线组成')
    }

    path = String(body.path ?? '').trim()
    if (!path) {
      throw new BadRequestError('请填写路由路径')
    }
    if (parentId === null) {
      if (!ROOT_PATH_RE.test(path)) {
        throw new BadRequestError('根级菜单路径需以 / 开头，如 /system')
      }
    }
    else if (!CHILD_PATH_RE.test(path)) {
      throw new BadRequestError('子菜单路径不能以 / 开头，如 user')
    }

    if (type === 'dir') {
      component = '/index/index'
    }
    else {
      component = String(body.component ?? '').trim()
      if (!component) {
        throw new BadRequestError('请填写页面组件路径')
      }
      if (component === '/index/index' || !COMPONENT_RE.test(component)) {
        throw new BadRequestError('页面组件路径需以 / 开头且不能为 /index/index，如 /system/user')
      }
    }

    isHide = toFlag(body.isHide, existing ? Number(existing.is_hide) : 0)
    isHideTab = toFlag(body.isHideTab, existing ? Number(existing.is_hide_tab) : 0)
    keepAlive = toFlag(body.keepAlive, existing ? Number(existing.keep_alive) : 0)
    fixedTab = toFlag(body.fixedTab, existing ? Number(existing.fixed_tab) : 0)
  }

  return {
    parentId,
    type,
    name,
    path,
    component,
    title,
    icon,
    authMark,
    sort,
    isHide,
    isHideTab,
    keepAlive,
    fixedTab,
    link,
    enabled,
  }
}

export function registerAdminMenuRoutes(router) {
  // 当前登录用户可见的菜单树（前端路由与侧边栏使用）
  router.get('/api/admin/menus', async (req, res) => {
    const auth = await requireAdmin(req, res)
    if (!auth) {
      return
    }
    ok(res, buildUserMenuTree(auth.access.menus))
  })

  // 完整菜单树（菜单管理页、角色授权弹窗使用）
  router.get('/api/admin/menus/all', async (req, res) => {
    const auth = await requireAdmin(req, res)
    if (!auth) {
      return
    }
    const canReadAll = auth.access.isSuper
      || auth.access.hasPage('Menus')
      || auth.access.hasButton('Role', 'permission')
    if (!canReadAll) {
      return fail(res, 403, '无权访问该页面')
    }
    ok(res, buildFullMenuTree(await listAllMenus()))
  })

  // 新增菜单 / 页面 / 按钮
  router.post('/api/admin/menus', async (req, res) => {
    const auth = await requireAdmin(req, res, { page: 'Menus', button: ['Menus', 'add'] })
    if (!auth) {
      return
    }

    const body = await readJson(req)
    const rows = await listAllMenus()
    const value = normalizeMenuPayload(body, { rows })

    if (await get('SELECT id FROM admin_menus WHERE name = ?', value.name)) {
      return fail(res, 409, value.type === 'button' ? '该页面下已存在相同的权限标识' : '路由名称已存在')
    }

    const now = new Date().toISOString()
    const result = await run(
      `INSERT INTO admin_menus
         (parent_id, type, name, path, component, title, icon, auth_mark, sort,
          is_hide, is_hide_tab, keep_alive, fixed_tab, link, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      value.parentId,
      value.type,
      value.name,
      value.path,
      value.component,
      value.title,
      value.icon,
      value.authMark,
      value.sort,
      value.isHide,
      value.isHideTab,
      value.keepAlive,
      value.fixedTab,
      value.link,
      value.enabled,
      now,
      now,
    )
    const newId = Number(result.lastInsertRowid)
    const tree = buildFullMenuTree(await listAllMenus())
    ok(res, findNode(tree, newId), '菜单创建成功')
  })

  // 编辑菜单 / 页面 / 按钮
  router.put('/api/admin/menus/:id', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'Menus', button: ['Menus', 'edit'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const rows = await listAllMenus()
    const existing = rows.find(row => Number(row.id) === id)
    if (!existing) {
      return fail(res, 404, '菜单不存在')
    }

    const body = await readJson(req)
    const value = normalizeMenuPayload(body, { rows, existing })

    if (await get('SELECT id FROM admin_menus WHERE name = ? AND id <> ?', value.name, id)) {
      return fail(res, 409, value.type === 'button' ? '该页面下已存在相同的权限标识' : '路由名称已存在')
    }

    const now = new Date().toISOString()
    await transaction(async () => {
      await run(
        `UPDATE admin_menus
         SET parent_id = ?, type = ?, name = ?, path = ?, component = ?, title = ?, icon = ?, auth_mark = ?,
             sort = ?, is_hide = ?, is_hide_tab = ?, keep_alive = ?, fixed_tab = ?, link = ?, enabled = ?,
             updated_at = ?
         WHERE id = ?`,
        value.parentId,
        value.type,
        value.name,
        value.path,
        value.component,
        value.title,
        value.icon,
        value.authMark,
        value.sort,
        value.isHide,
        value.isHideTab,
        value.keepAlive,
        value.fixedTab,
        value.link,
        value.enabled,
        now,
        id,
      )

      // 禁用目录/页面时，级联禁用其所有后代节点
      if (value.enabled === 0 && value.type !== 'button') {
        const descendantIds = collectSubtreeIds(rows, id).filter(itemId => itemId !== id)
        for (const descendantId of descendantIds) {
          await run('UPDATE admin_menus SET enabled = 0, updated_at = ? WHERE id = ?', now, descendantId)
        }
      }
    })

    const tree = buildFullMenuTree(await listAllMenus())
    ok(res, findNode(tree, id), '菜单更新成功')
  })

  // 删除菜单（子节点与角色授权关系由外键级联删除）
  router.delete('/api/admin/menus/:id', async (req, res, { params }) => {
    const auth = await requireAdmin(req, res, { page: 'Menus', button: ['Menus', 'delete'] })
    if (!auth) {
      return
    }

    const id = parseId(params.id)
    const existing = await get('SELECT id FROM admin_menus WHERE id = ?', id)
    if (!existing) {
      return fail(res, 404, '菜单不存在')
    }

    await run('DELETE FROM admin_menus WHERE id = ?', id)
    ok(res, null, '菜单删除成功')
  })
}
