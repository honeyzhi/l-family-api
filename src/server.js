import { createServer } from 'node:http'
import { close, dialect } from './db.js'
import { CORS_HEADERS, fail } from './response.js'
import { normalizeItemSellers } from './normalize-sellers.js'
import { createRouter } from './router.js'
import { seedIfEmpty } from './seed.js'
import { registerAdminAuthRoutes } from './routes/admin-auth.js'
import { registerAdminBusinessRoutes } from './routes/admin-business.js'
import { registerAdminMenuRoutes } from './routes/admin-menus.js'
import { registerAdminRoleRoutes } from './routes/admin-roles.js'
import { registerAdminUserRoutes } from './routes/admin-users.js'
import { registerAddressRoutes } from './routes/addresses.js'
import { registerArchiveRoutes } from './routes/archive.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerBootstrapRoute } from './routes/bootstrap.js'
import { registerCategoryRoutes } from './routes/categories.js'
import { registerChatRoutes } from './routes/chats.js'
import { registerItemRoutes } from './routes/items.js'
import { registerOrderRoutes } from './routes/orders.js'
import { registerPostRoutes } from './routes/posts.js'
import { registerProfileRoutes } from './routes/profile.js'
import { registerReportRoutes } from './routes/reports.js'
import { registerReviewRoutes } from './routes/reviews.js'
import { registerSearchRoutes } from './routes/search.js'
import { registerUploadRoutes } from './routes/upload.js'
import { registerUserRoutes } from './routes/users.js'

// 首次启动自动建表 + 写入初始数据（Postgres 模式只补数据，不建表）
await seedIfEmpty()
// 修正历史演示数据里残留的虚拟卖家名，保证 seller 与 owner_id 一致
await normalizeItemSellers()

const router = createRouter()

router.get('/api/health', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', ...CORS_HEADERS })
  res.end(JSON.stringify({ code: 200, msg: 'ok', data: { status: 'ok', db: dialect, time: new Date().toISOString() } }))
})

registerAuthRoutes(router)
registerBootstrapRoute(router)
registerProfileRoutes(router)
registerUserRoutes(router)
registerItemRoutes(router)
registerCategoryRoutes(router)
registerArchiveRoutes(router)
registerOrderRoutes(router)
registerAddressRoutes(router)
registerChatRoutes(router)
registerSearchRoutes(router)
registerPostRoutes(router)
registerReviewRoutes(router)
registerReportRoutes(router)
registerUploadRoutes(router)

// 管理后台（Art Design Pro）RBAC 接口
registerAdminAuthRoutes(router)
registerAdminUserRoutes(router)
registerAdminRoleRoutes(router)
registerAdminMenuRoutes(router)
registerAdminBusinessRoutes(router)

const server = createServer(async (req, res) => {
  // CORS 预检
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS)
    res.end()
    return
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  const matched = router.match(req.method || 'GET', url.pathname)

  if (!matched) {
    fail(res, 404, `接口不存在：${req.method} ${url.pathname}`)
    return
  }

  try {
    await matched.handler(req, res, { params: matched.params, url })
  }
  catch (error) {
    console.error(`[${req.method} ${url.pathname}]`, error)
    if (res.headersSent) {
      res.end()
      return
    }
    fail(res, error.status || 500, error.message || '服务器内部错误')
  }
})

const port = Number(process.env.PORT || 3000)
server.listen(port, '0.0.0.0', () => {
  console.log(`L-FAMILY API 已启动： http://127.0.0.1:${port} （数据库：${dialect}）`)
  console.log(`健康检查： http://127.0.0.1:${port}/api/health`)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(async () => {
      await close()
      process.exit(0)
    })
  })
}
