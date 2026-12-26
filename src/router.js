/**
 * 极简路由器：支持 /api/items/:id 形式的动态参数。
 */
export function createRouter() {
  const routes = []

  function add(method, pattern, handler) {
    const keys = []
    const source = pattern
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\?:([A-Za-z0-9_]+)/g, (_, key) => {
        keys.push(key)
        return '([^/]+)'
      })
    routes.push({ method, regex: new RegExp(`^${source}/?$`), keys, handler })
  }

  const router = {
    get: (pattern, handler) => add('GET', pattern, handler),
    post: (pattern, handler) => add('POST', pattern, handler),
    put: (pattern, handler) => add('PUT', pattern, handler),
    patch: (pattern, handler) => add('PATCH', pattern, handler),
    delete: (pattern, handler) => add('DELETE', pattern, handler),
    /** 返回匹配的 handler 与参数；未匹配返回 null */
    match(method, pathname) {
      for (const route of routes) {
        if (route.method !== method) {
          continue
        }
        const matched = route.regex.exec(pathname)
        if (!matched) {
          continue
        }
        const params = {}
        route.keys.forEach((key, index) => {
          params[key] = decodeURIComponent(matched[index + 1])
        })
        return { handler: route.handler, params }
      }
      return null
    },
  }

  return router
}
