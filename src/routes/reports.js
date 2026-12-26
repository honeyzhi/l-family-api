import { resolveUser } from '../auth.js'
import { run } from '../db.js'
import { BadRequestError, created, readJson, requireFields } from '../response.js'

const TARGET_TYPES = ['items', 'posts', 'reviews', 'chats']

/** 小程序提交举报，进入后台审核队列 */
export function registerReportRoutes(router) {
  router.post('/api/reports', async (req, res) => {
    const user = await resolveUser(req)
    const body = await readJson(req)
    requireFields(body, ['targetType', 'targetId'])
    const targetType = String(body.targetType)
    if (!TARGET_TYPES.includes(targetType)) {
      throw new BadRequestError(`举报类型必须是：${TARGET_TYPES.join(' / ')}`)
    }
    const reason = String(body.reason || '').trim()
    if (reason.length > 200) {
      throw new BadRequestError('举报原因最多 200 字')
    }
    const result = await run(
      `INSERT INTO reports (target_type, target_id, reason, reporter_id, status, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?) RETURNING id`,
      targetType,
      String(body.targetId),
      reason,
      user.id,
      new Date().toISOString(),
    )
    created(res, { id: Number(result.lastInsertRowid), status: 'pending' }, '举报已提交')
  })
}
