import { all } from '../db.js'
import { formatDateTime } from './security.js'

export function toBool(value) {
  return Number(value) === 1 || value === true
}

function sortRows(rows) {
  return [...rows].sort((a, b) => Number(a.sort) - Number(b.sort) || Number(a.id) - Number(b.id))
}

/** 读取全部菜单/按钮（含禁用），按 sort、id 排序 */
export function listAllMenus() {
  return all('SELECT * FROM admin_menus ORDER BY sort ASC, id ASC')
}

/**
 * 生成前端路由使用的菜单树（只包含 dir / menu，按钮挂在所属页面的 meta.authList）。
 * - 目录节点带 children；页面节点不带 children 字段
 * - 没有任何可见子节点的目录会被移除
 */
export function buildUserMenuTree(rows) {
  const sorted = sortRows(rows)
  const nodes = new Map()

  for (const row of sorted) {
    if (row.type === 'button') {
      continue
    }
    const meta = {
      title: row.title,
      icon: row.icon || '',
      keepAlive: toBool(row.keep_alive),
      isHide: toBool(row.is_hide),
      isHideTab: toBool(row.is_hide_tab),
      fixedTab: toBool(row.fixed_tab),
    }
    if (row.link) {
      meta.link = row.link
    }
    nodes.set(Number(row.id), {
      id: Number(row.id),
      name: row.name,
      path: row.path,
      component: row.component,
      meta,
    })
  }

  for (const row of sorted) {
    if (row.type !== 'button') {
      continue
    }
    const parent = nodes.get(Number(row.parent_id))
    if (!parent) {
      continue
    }
    if (!parent.meta.authList) {
      parent.meta.authList = []
    }
    parent.meta.authList.push({
      id: Number(row.id),
      title: row.title,
      authMark: row.auth_mark,
    })
  }

  const roots = []
  for (const row of sorted) {
    if (row.type === 'button') {
      continue
    }
    const node = nodes.get(Number(row.id))
    const parent = row.parent_id ? nodes.get(Number(row.parent_id)) : null
    if (parent && parent !== node) {
      if (!parent.children) {
        parent.children = []
      }
      parent.children.push(node)
    }
    else {
      roots.push(node)
    }
  }

  const prune = list => list.filter((node) => {
    if (node.children) {
      node.children = prune(node.children)
      if (node.children.length === 0) {
        return false
      }
    }
    return true
  })

  return prune(roots)
}

/**
 * 生成菜单管理 / 角色授权使用的完整树（含禁用项与按钮）。
 * 按钮作为所属页面的子节点出现，同时汇总到父节点的 meta.authList。
 */
export function buildFullMenuTree(rows) {
  const sorted = sortRows(rows)
  const nodes = new Map()

  for (const row of sorted) {
    const meta = {
      title: row.title,
      icon: row.icon || '',
      keepAlive: toBool(row.keep_alive),
      isHide: toBool(row.is_hide),
      isHideTab: toBool(row.is_hide_tab),
      fixedTab: toBool(row.fixed_tab),
      enabled: toBool(row.enabled),
      sort: Number(row.sort),
    }
    if (row.link) {
      meta.link = row.link
    }
    if (row.type === 'button') {
      meta.authMark = row.auth_mark
    }
    nodes.set(Number(row.id), {
      id: Number(row.id),
      parentId: row.parent_id ? Number(row.parent_id) : null,
      type: row.type,
      name: row.name,
      path: row.path,
      component: row.component,
      meta,
      createTime: formatDateTime(row.created_at),
      updateTime: formatDateTime(row.updated_at),
    })
  }

  for (const row of sorted) {
    if (row.type !== 'button') {
      continue
    }
    const parent = nodes.get(Number(row.parent_id))
    if (!parent) {
      continue
    }
    if (!parent.meta.authList) {
      parent.meta.authList = []
    }
    parent.meta.authList.push({
      id: Number(row.id),
      title: row.title,
      authMark: row.auth_mark,
      enabled: toBool(row.enabled),
      sort: Number(row.sort),
    })
  }

  const roots = []
  for (const row of sorted) {
    const node = nodes.get(Number(row.id))
    const parent = row.parent_id ? nodes.get(Number(row.parent_id)) : null
    if (parent && parent !== node) {
      if (!parent.children) {
        parent.children = []
      }
      parent.children.push(node)
    }
    else {
      roots.push(node)
    }
  }

  return roots
}

/** 返回节点自身及其全部后代 id（数字数组） */
export function collectSubtreeIds(rows, id) {
  const targetId = Number(id)
  const childrenByParent = new Map()
  for (const row of rows) {
    const parentId = row.parent_id === null || row.parent_id === undefined ? null : Number(row.parent_id)
    if (parentId === null) {
      continue
    }
    if (!childrenByParent.has(parentId)) {
      childrenByParent.set(parentId, [])
    }
    childrenByParent.get(parentId).push(Number(row.id))
  }

  const result = []
  const stack = [targetId]
  const seen = new Set()
  while (stack.length > 0) {
    const current = stack.pop()
    if (seen.has(current)) {
      continue
    }
    seen.add(current)
    result.push(current)
    for (const childId of childrenByParent.get(current) || []) {
      stack.push(childId)
    }
  }
  return result
}

/** 返回节点的所有祖先 id（不含自身，从父到根） */
export function collectAncestorIds(rows, id) {
  const parentById = new Map(rows.map(row => [Number(row.id), row.parent_id === null || row.parent_id === undefined ? null : Number(row.parent_id)]))
  const result = []
  const seen = new Set([Number(id)])
  let current = parentById.get(Number(id))
  while (current !== null && current !== undefined && !seen.has(current)) {
    seen.add(current)
    result.push(current)
    current = parentById.get(current)
  }
  return result
}
