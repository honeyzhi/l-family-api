import { resolveUser } from '../auth.js'
import { all, get, run } from '../db.js'
import { mapMessage, mapThread } from '../mappers.js'
import { BadRequestError, created, ok, readJson } from '../response.js'

const KINDS = ['text', 'image', 'item', 'transfer', 'location']

function previewOf(message) {
  switch (message.kind) {
    case 'image':
      return '[图片]'
    case 'transfer':
      return `[转账] ¥${message.amount ?? ''}`
    case 'location':
      return `[位置] ${message.text}`
    case 'item':
      return `[宝贝] ${message.text}`
    default:
      return message.text
  }
}

export function registerChatRoutes(router) {
  router.get('/api/chats/threads', async (req, res) => {
    const user = await resolveUser(req)
    const rows = await all('SELECT * FROM chat_threads WHERE user_id = ? ORDER BY created_at DESC', user.id)
    ok(res, rows.map(mapThread))
  })

  const readThread = async (req, res, { params }) => {
    const user = await resolveUser(req)
    await run('UPDATE chat_threads SET unread = false WHERE user_id = ? AND seller = ?', user.id, params.seller)
    const row = await get('SELECT * FROM chat_threads WHERE user_id = ? AND seller = ?', user.id, params.seller)
    ok(res, row ? mapThread(row) : null)
  }
  router.patch('/api/chats/threads/:seller/read', readThread)
  router.post('/api/chats/threads/:seller/read', readThread)

  router.get('/api/chats/:seller/messages', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const rows = await all(
      'SELECT * FROM chat_messages WHERE user_id = ? AND seller = ? ORDER BY created_at ASC, id ASC',
      user.id,
      params.seller,
    )
    ok(res, rows.map(mapMessage))
  })

  // 发送消息（文本 / 图片 / 宝贝 / 转账 / 位置）
  router.post('/api/chats/:seller/messages', async (req, res, { params }) => {
    const user = await resolveUser(req)
    const seller = params.seller
    const body = await readJson(req)
    const kind = String(body.kind || 'text')
    if (!KINDS.includes(kind)) {
      throw new BadRequestError(`消息类型必须是：${KINDS.join(' / ')}`)
    }
    const text = String(body.text || '').trim()
    if (!text && kind === 'text') {
      throw new BadRequestError('消息内容不能为空')
    }

    const thread = await get('SELECT * FROM chat_threads WHERE user_id = ? AND seller = ?', user.id, seller)
    if (!thread) {
      await run(
        'INSERT INTO chat_threads (user_id, seller, avatar, preview, time, unread, item_img) VALUES (?, ?, ?, ?, ?, false, ?)',
        user.id,
        seller,
        '',
        '',
        '刚刚',
        '',
      )
    }

    const id = `${seller}-${Date.now()}`
    await run(
      `INSERT INTO chat_messages (id, user_id, seller, from_role, text, time, kind, img, item_id, amount)
       VALUES (?, ?, ?, 'me', ?, ?, ?, ?, ?, ?)`,
      id,
      user.id,
      seller,
      text,
      '刚刚',
      kind,
      String(body.img || ''),
      body.itemId ?? null,
      body.amount ?? null,
    )
    await run(
      'UPDATE chat_threads SET preview = ?, time = ?, unread = false WHERE user_id = ? AND seller = ?',
      previewOf({ kind, text, amount: body.amount }),
      '刚刚',
      user.id,
      seller,
    )
    created(res, mapMessage(await get('SELECT * FROM chat_messages WHERE id = ?', id)))
  })
}
