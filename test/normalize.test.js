import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

const DB_FILE = join(process.cwd(), 'data', `test-normalize-${process.pid}.db`)
process.env.DB_FILE = DB_FILE
process.env.SUPABASE_DB_URL = ''
process.env.DATABASE_URL = ''

const { all, close, initSchema, run } = await import('../src/db.js')
const { normalizeItemSellers } = await import('../src/normalize-sellers.js')

describe('商品卖家名归一（历史演示数据修复）', () => {
  before(() => {
    initSchema()
  })

  after(() => {
    close()
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        rmSync(`${DB_FILE}${suffix}`)
      }
      catch {
        // 文件不存在时忽略
      }
    }
  })

  it('把残留的虚拟卖家名修正为 owner_id 对应的真实用户昵称，且幂等', async () => {
    const user = await run(
      'INSERT INTO users (username, name) VALUES (?, ?) RETURNING id',
      '2969768753', '哈尼木只',
    )
    const ownerId = Number(user.lastInsertRowid)
    for (const [title, seller] of [
      ['橹穆 比耶', '糖罐克拉酱'],
      ['尹净汉 小卡', '小卡收纳中'],
      ['本来就是我的', '哈尼木只'],
    ]) {
      await run(
        'INSERT INTO items (owner_id, title, cat, seller) VALUES (?, ?, ?, ?)',
        ownerId, title, '小卡', seller,
      )
    }

    assert.equal(await normalizeItemSellers(), 2)
    const rows = await all('SELECT title, seller FROM items ORDER BY id')
    assert.equal(rows.length, 3)
    assert.ok(rows.every(row => row.seller === '哈尼木只'))
    assert.equal(await normalizeItemSellers(), 0, '重复执行不应再改动数据')
  })
})
