import { resolveUser } from '../auth.js'
import { all, get } from '../db.js'
import { decorateItemsWithWants } from '../item-wants.js'
import { fail, ok } from '../response.js'

/** 与后台资料接口一致：支持相册压缩后的 base64 头像 */
const MAX_AVATAR_LENGTH = 200000

/** 把关键词里的 LIKE 通配符转义，避免用户输入 % / _ 匹配到所有人 */
function escapeLike(value) {
  return value.replace(/[\\%_]/g, ch => `\\${ch}`)
}

/** 用户公开资料（不含密码、邮箱、手机号） */
function mapUserResult(row) {
  return {
    id: Number(row.id),
    username: row.username,
    name: row.name,
    avatar: row.avatar && row.avatar.length <= MAX_AVATAR_LENGTH ? row.avatar : '',
    bio: row.bio || '',
    onSaleCount: Number(row.on_sale_count || 0),
  }
}

const USER_WITH_COUNT_SQL = `
  SELECT u.id, u.username, u.name, u.avatar, u.bio,
         (SELECT COUNT(*) FROM items i WHERE i.owner_id = u.id AND i.status = 'onsale') AS on_sale_count
  FROM users u
`

export function registerUserRoutes(router) {
  // 搜索用户：按昵称 / 用户名模糊匹配，返回在售闲置数，供首页搜索框联动
  // 需注册在 /api/users/:id 之前，避免被动态参数路由抢先匹配
  router.get('/api/users/search', async (req, res, { url }) => {
    const keyword = String(url.searchParams.get('q') || '').trim()
    if (!keyword) {
      return ok(res, [])
    }
    const lower = keyword.toLowerCase()
    const like = `%${escapeLike(lower)}%`
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 8, 1), 20)
    const rows = await all(
      `${USER_WITH_COUNT_SQL}
       WHERE lower(u.name) LIKE ? ESCAPE '\\' OR lower(u.username) LIKE ? ESCAPE '\\'
       ORDER BY CASE WHEN lower(u.name) = ? THEN 0 ELSE 1 END, u.id ASC
       LIMIT ?`,
      like,
      like,
      lower,
      limit,
    )
    ok(res, rows.map(mapUserResult))
  })

  // 用户主页：公开资料 + TA 的在售闲置，供搜索结果点头像进入
  router.get('/api/users/:id', async (req, res, { params }) => {
    const userId = Number(params.id)
    if (!Number.isInteger(userId) || userId <= 0) {
      return fail(res, 404, '用户不存在')
    }
    const row = await get(`${USER_WITH_COUNT_SQL} WHERE u.id = ?`, userId)
    if (!row) {
      return fail(res, 404, '用户不存在')
    }
    const caller = await resolveUser(req)
    const itemRows = await all(
      'SELECT * FROM items WHERE owner_id = ? AND status = \'onsale\' ORDER BY created_at DESC, id DESC',
      userId,
    )
    const items = await decorateItemsWithWants(itemRows, caller)
    ok(res, { user: mapUserResult(row), items })
  })
}
