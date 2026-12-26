import { resolveUser } from '../auth.js'
import { all, get, run } from '../db.js'
import { mapPost } from '../mappers.js'
import { BadRequestError, created, fail, ok, readJson } from '../response.js'

export function registerPostRoutes(router) {
  router.get('/api/posts', async (req, res) => {
    const user = await resolveUser(req)
    ok(res, (await all('SELECT * FROM posts WHERE user_id = ? ORDER BY id ASC', user.id)).map(mapPost))
  })

  router.post('/api/posts', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    const text = String(body.text || '').trim()
    if (!text) {
      throw new BadRequestError('动态内容不能为空')
    }
    const images = Array.isArray(body.images) ? body.images : []
    const result = await run(
      `INSERT INTO posts (user_id, text, images, time, likes, comments, liked)
       VALUES (?, ?, ?, ?, 0, 0, false) RETURNING id`,
      user.id,
      text,
      JSON.stringify(images),
      '刚刚',
    )
    created(res, mapPost(await get('SELECT * FROM posts WHERE id = ?', Number(result.lastInsertRowid))))
  })

  router.post('/api/posts/:id/like', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const post = await get('SELECT * FROM posts WHERE id = ? AND user_id = ?', Number(params.id), user.id)
    if (!post) {
      return fail(res, 404, '动态不存在')
    }
    const liked = !post.liked
    await run('UPDATE posts SET liked = ?, likes = likes + ? WHERE id = ?', liked, liked ? 1 : -1, post.id)
    ok(res, mapPost(await get('SELECT * FROM posts WHERE id = ?', post.id)))
  })
}
