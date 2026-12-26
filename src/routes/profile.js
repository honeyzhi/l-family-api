import { publicUser, resolveUser } from '../auth.js'
import { normalizeAvatar } from '../avatar.js'
import { run } from '../db.js'
import { BadRequestError, ok, readJson } from '../response.js'
import { syncAppProfileToAdmin } from '../sync-account.js'

export function registerProfileRoutes(router) {
  router.get('/api/profile', async (req, res) => {
    ok(res, publicUser(await resolveUser(req)))
  })

  router.put('/api/profile', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const name = body.name !== undefined ? String(body.name).trim() : user.name
    const bio = body.bio !== undefined ? String(body.bio).trim() : user.bio
    const avatar = body.avatar !== undefined ? await normalizeAvatar(body.avatar) : user.avatar
    if (!name) {
      throw new BadRequestError('昵称不能为空')
    }
    if (name.length > 24) {
      throw new BadRequestError('昵称最多 24 个字')
    }
    if (bio.length > 80) {
      throw new BadRequestError('个性签名最多 80 个字')
    }
    await run('UPDATE users SET name = ?, bio = ?, avatar = ? WHERE id = ?', name, bio, avatar, user.id)
    // 名下所有商品的卖家名跟随昵称更新（seller 必须与 owner_id 一致）
    await run('UPDATE items SET seller = ? WHERE owner_id = ?', name, user.id)
    // 同步头像与昵称到同邮箱的后台账号
    await syncAppProfileToAdmin(user.email, name, avatar)
    ok(res, publicUser({ ...user, name, bio, avatar }))
  })
}
