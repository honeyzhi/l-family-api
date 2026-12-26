import { randomUUID } from 'node:crypto'
import { get, run } from './db.js'

/** 从 Authorization: Bearer <token> 解析当前登录用户 */
export async function getAuthUser(req) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) {
    return null
  }
  return (await get(
    `SELECT users.* FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE sessions.token = ?`,
    token,
  )) || null
}

/**
 * 当前请求用户：优先 token，未登录时回退到演示用户（单机演示模式）。
 * 前端未登录也能浏览/收藏，登录后数据归属真实账号。
 */
export async function resolveUser(req) {
  const authUser = await getAuthUser(req)
  if (authUser) {
    return authUser
  }
  return await get('SELECT * FROM users ORDER BY id ASC LIMIT 1')
}

/** 创建登录会话 */
export async function createSession(userId) {
  const token = randomUUID()
  await run('INSERT INTO sessions (token, user_id) VALUES (?, ?)', token, userId)
  return token
}

/** 删除会话 */
export async function destroySession(req) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (token) {
    await run('DELETE FROM sessions WHERE token = ?', token)
  }
}

/** 对外返回的用户信息（不包含密码） */
export function publicUser(user) {
  if (!user) {
    return null
  }
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    nickname: user.name,
    bio: user.bio,
    avatar: user.avatar,
    phone: user.phone,
    email: user.email,
  }
}
