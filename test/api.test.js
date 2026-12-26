import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import sharp from 'sharp'

const PORT = 3998
const BASE = `http://127.0.0.1:${PORT}`
const DB_FILE = join(process.cwd(), 'data', `test-${process.pid}.db`)

let child

async function request(path, options) {
  const res = await fetch(BASE + path, options)
  const json = await res.json()
  return { status: res.status, json }
}

function send(path, method, body) {
  return request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

const post = (path, body) => send(path, 'POST', body)
const put = (path, body) => send(path, 'PUT', body)

before(async () => {
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), DB_FILE, SMTP_HOST: '', SMTP_USER: '', SMTP_PASS: '' },
    stdio: 'ignore',
  })
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`)
      if (res.ok) {
        return
      }
    }
    catch {
      // 等待服务启动
    }
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error('API 服务未能启动')
})

after(() => {
  child?.kill()
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      rmSync(DB_FILE + suffix)
    }
    catch {
      // 文件不存在时忽略
    }
  }
})

describe('L-FAMILY API', () => {
  it('健康检查返回 sqlite 模式', async () => {
    const { status, json } = await request('/api/health')
    assert.equal(status, 200)
    assert.equal(json.code, 200)
    assert.equal(json.data.db, 'sqlite')
  })

  it('bootstrap 返回种子数据且顺序稳定', async () => {
    const { json } = await request('/api/bootstrap')
    assert.equal(json.data.items.length, 68)
    assert.equal(json.data.items[0].id, 1001)
    assert.equal(json.data.archiveCards.length, 321)
    assert.equal(json.data.archiveCards[0].id, 'k001')
    assert.equal(json.data.chatThreads.length, 4)
    assert.deepEqual(json.data.browseHistoryIds, [1, 3, 2, 5])
  })

  it('地址表单：新增、编辑、设默认、删除', async () => {
    const created = await post('/api/addresses', { name: '测试用户', phone: '13800000000', detail: '广州市天河区体育西路 88 号', isDefault: true })
    assert.equal(created.status, 201)
    assert.equal(created.json.data.isDefault, true)
    const id = created.json.data.id

    const updated = await put(`/api/addresses/${id}`, { name: '测试用户2', phone: '13900000000', detail: '深圳市南山区科技园 1 号' })
    assert.equal(updated.json.data.name, '测试用户2')
    assert.equal(updated.json.data.short, '深圳市南山区')

    const deleted = await request(`/api/addresses/${id}`, { method: 'DELETE' })
    assert.equal(deleted.json.code, 200)
  })

  it('发布商品后可编辑、想要、下架', async () => {
    const created = await post('/api/items', { title: '测试出物', cat: '小卡', price: 66, swap: true, shipping: '包邮', img: '/x.jpg' })
    assert.equal(created.status, 201)
    const id = created.json.data.id
    assert.equal(created.json.data.seller, '蓝粉卡册主')

    const updated = await put(`/api/items/${id}`, { price: 88, title: '改价后的出物' })
    assert.equal(updated.json.data.price, 88)

    const wanted = await post(`/api/items/${id}/wanted`, { wanted: true })
    assert.equal(wanted.json.data.wanted, true)

    const list = await request('/api/items?mine=1')
    assert.ok(list.json.data.some(item => item.id === id))

    const deleted = await request(`/api/items/${id}`, { method: 'DELETE' })
    assert.equal(deleted.json.code, 200)
    const detail = await request(`/api/items/${id}`)
    assert.equal(detail.status, 404)
  })

  it('搜索历史去重置顶', async () => {
    await post('/api/search-history', { keyword: '橹穆' })
    await post('/api/search-history', { keyword: '尹净汉' })
    const res = await post('/api/search-history', { keyword: '橹穆' })
    assert.equal(res.json.data[0], '橹穆')
    assert.equal(res.json.data.filter(keyword => keyword === '橹穆').length, 1)
  })

  it('浏览记录去重且最新的排在最前面', async () => {
    await post('/api/browse-history', { itemId: 4 })
    const res = await post('/api/browse-history', { itemId: 1 })
    assert.equal(res.json.data[0], 1)
    assert.equal(new Set(res.json.data).size, res.json.data.length)
  })

  it('订单评价会写入评价并完成订单', async () => {
    const res = await post('/api/orders/o2/review', { rating: 5, content: '包装很好' })
    assert.equal(res.json.data.order.status, '已完成')
    assert.equal(res.json.data.review.text, '包装很好')

    const reviews = await request('/api/reviews')
    assert.ok(reviews.json.data.some(review => review.text === '包装很好'))
  })

  it('聊天消息落库并更新会话预览', async () => {
    const res = await post(`/api/chats/${encodeURIComponent('小卡收纳中')}/messages`, { text: '在吗' })
    assert.equal(res.json.data.text, '在吗')
    const threads = await request('/api/chats/threads')
    const thread = threads.json.data.find(item => item.seller === '小卡收纳中')
    assert.equal(thread.preview, '在吗')
  })

  it('邮箱注册后可登录，重复邮箱被拒绝', async () => {
    const email = `fan${Date.now()}@example.com`
    const registered = await post('/api/auth/register', {
      email,
      code: '888666',
      password: 'secret66',
      name: '新克拉',
    })
    assert.equal(registered.status, 200)
    assert.equal(registered.json.data.user.email, email)
    assert.ok(registered.json.data.token)

    const duplicate = await post('/api/auth/register', {
      email,
      code: '888666',
      password: 'secret66',
      name: '新克拉',
    })
    assert.equal(duplicate.status, 409)

    const login = await post('/api/auth/login', { email, password: 'secret66' })
    assert.equal(login.status, 200)
    assert.ok(login.json.data.token)

    const wrongCode = await post('/api/auth/register', {
      email: `x${Date.now()}@example.com`,
      code: '000000',
      password: 'secret66',
      name: 'x',
    })
    assert.equal(wrongCode.status, 400)
  })

  it('邮箱验证码可以重置密码', async () => {
    const email = `reset${Date.now()}@example.com`
    await post('/api/auth/register', { email, code: '888666', password: 'first66', name: '重置测试' })

    const reset = await post('/api/auth/reset-password', { email, code: '888666', password: 'second66' })
    assert.equal(reset.status, 200)

    const oldLogin = await post('/api/auth/login', { email, password: 'first66' })
    assert.equal(oldLogin.status, 400)
    const newLogin = await post('/api/auth/login', { email, password: 'second66' })
    assert.equal(newLogin.status, 200)

    const wrongCode = await post('/api/auth/reset-password', { email, code: '000000', password: 'third666' })
    assert.equal(wrongCode.status, 400)
  })

  it('只支持邮箱注册，邮箱验证码可登录', async () => {
    const noEmail = await post('/api/auth/register', { username: 'noemail', code: '888666', password: 'secret66' })
    assert.equal(noEmail.status, 400)

    const email = `codelogin${Date.now()}@example.com`
    await post('/api/auth/register', { email, code: '888666', password: 'secret66', name: '验证码登录' })

    const sent = await post('/api/auth/send-code', { email })
    assert.equal(sent.status, 200)
    assert.equal(sent.json.data.code, '888666')

    const badEmail = await post('/api/auth/send-code', { email: '13800001004' })
    assert.equal(badEmail.status, 400)

    const codeLogin = await post('/api/auth/login', { email, code: '888666' })
    assert.equal(codeLogin.status, 200)
    assert.ok(codeLogin.json.data.token)

    const unknown = await post('/api/auth/login', { email: `unknown${Date.now()}@example.com`, code: '888666' })
    assert.equal(unknown.status, 400)
  })

  it('新注册账号初始化完整图鉴（全部 none）且统计接口可用', async () => {
    const email = `catalog${Date.now()}@example.com`
    const registered = await post('/api/auth/register', {
      email, code: '888666', password: 'secret66', name: '卡池新人',
    })
    assert.equal(registered.status, 200)
    const token = registered.json.data.token
    const userId = registered.json.data.user.id
    const auth = { headers: { Authorization: `Bearer ${token}` } }

    const bootstrap = await request('/api/bootstrap', auth)
    assert.equal(bootstrap.status, 200)
    const cards = bootstrap.json.data.archiveCards
    assert.equal(cards.length, 321)
    assert.ok(cards.every(card => card.state === 'none'))
    assert.ok(cards.every(card => card.catalogId))
    assert.ok(cards.every(card => card.id.startsWith(`${userId}_`)))

    // 重复登录时初始化幂等，不会插入重复卡
    const relogin = await post('/api/auth/login', { email, password: 'secret66' })
    assert.equal(relogin.status, 200)
    const again = await request('/api/bootstrap', {
      headers: { Authorization: `Bearer ${relogin.json.data.token}` },
    })
    assert.equal(again.json.data.archiveCards.length, 321)

    const stats = await request('/api/archive/stats?group=album', auth)
    assert.equal(stats.status, 200)
    assert.equal(stats.json.data.total, 321)
    assert.equal(stats.json.data.owned, 0)
    assert.equal(stats.json.data.rate, 0)
    assert.ok(stats.json.data.groups.length > 0)
    const byMember = await request('/api/archive/stats?group=member', auth)
    assert.equal(byMember.json.data.group, 'member')
    assert.equal(byMember.json.data.total, 321)
  })

  it('图鉴重复卡生成出物草稿，发布后可反查图鉴状态', async () => {
    // 未登录回退到 demo 用户，选一张已有卡标为 duplicate
    const marked = await post('/api/archive-cards/k001/state', { state: 'duplicate' })
    assert.equal(marked.status, 200)
    assert.equal(marked.json.data.state, 'duplicate')

    const draft = await post('/api/archive-cards/k001/to-item')
    assert.equal(draft.status, 200)
    assert.equal(draft.json.data.catalogId, 'k001')
    assert.equal(draft.json.data.member, '橹穆')
    assert.equal(draft.json.data.album, '发光物')
    assert.ok(draft.json.data.img)

    // 非 duplicate 卡不能生成草稿
    const rejected = await post('/api/archive-cards/k002/to-item')
    assert.equal(rejected.status, 409)

    const published = await post('/api/items', {
      title: draft.json.data.title,
      cat: draft.json.data.cat,
      price: 120,
      img: draft.json.data.img,
      catalog_id: draft.json.data.catalogId,
      condition: '几乎全新',
      attrs: draft.json.data.attrs,
    })
    assert.equal(published.status, 201)
    const itemId = published.json.data.id
    assert.equal(published.json.data.catalogId, 'k001')
    assert.equal(published.json.data.condition, '几乎全新')

    const list = await request('/api/items')
    assert.ok(list.json.data.some(item => item.id === itemId && item.catalogId === 'k001'))

    // demo 自己已有该卡（duplicate），不是缺口
    const ownerRelated = await request(`/api/items/${itemId}/related-card`)
    assert.equal(ownerRelated.status, 200)
    assert.equal(ownerRelated.json.data.state, 'duplicate')
    assert.equal(ownerRelated.json.data.isGap, false)

    // 新注册账号还没有这张卡，应识别为缺口
    const email = `related${Date.now()}@example.com`
    const fresh = await post('/api/auth/register', { email, code: '888666', password: 'secret66', name: '新买家' })
    const freshAuth = { headers: { Authorization: `Bearer ${fresh.json.data.token}` } }
    const buyerRelated = await request(`/api/items/${itemId}/related-card`, freshAuth)
    assert.equal(buyerRelated.json.data.catalogId, 'k001')
    assert.equal(buyerRelated.json.data.state, 'none')
    assert.equal(buyerRelated.json.data.isGap, true)

    // 无关联商品返回 null
    const noCatalog = await post('/api/items', { title: '普通周边', cat: '其他', price: 10 })
    const nullRelated = await request(`/api/items/${noCatalog.json.data.id}/related-card`)
    assert.equal(nullRelated.json.data, null)
  })

  it('品类扩展与动态属性：新增品类与 attrs/condition 保存', async () => {
    const categories = await request('/api/categories')
    assert.equal(categories.status, 200)
    const names = categories.json.data.map(item => item.name)
    assert.ok(['小卡', '大王扇', '专辑', 'miniteen', '发光物', '应援棒', '管理组周边', '其他'].every(name => names.includes(name)))
    const smallCard = categories.json.data.find(item => item.name === '小卡')
    assert.ok(smallCard.fields.some(field => field.key === 'member'))

    const created = await post('/api/items', {
      title: '一代应援棒',
      cat: '应援棒',
      price: 300,
      condition: '全新未拆',
      attrs: { batch: '一代', group: 'SEVENTEEN' },
    })
    assert.equal(created.status, 201)
    assert.equal(created.json.data.condition, '全新未拆')
    assert.deepEqual(created.json.data.attrs, { batch: '一代', group: 'SEVENTEEN' })

    // 必填动态属性缺失时拒绝
    const invalid = await post('/api/items', {
      title: '缺成员的小卡', cat: '小卡', price: 10, attrs: { version: 'HMV' },
    })
    assert.equal(invalid.status, 400)
  })

  it('多用户想要独立记录，互不影响且 wantedCount 正确', async () => {
    const item = await post('/api/items', { title: '多人想要测试', cat: '小卡', price: 50 })
    const id = item.json.data.id

    const first = await post(`/api/items/${id}/wanted`, { wanted: true })
    assert.equal(first.json.data.mineWanted, true)
    assert.equal(first.json.data.wantedCount, 1)

    const email = `wants${Date.now()}@example.com`
    const second = await post('/api/auth/register', { email, code: '888666', password: 'secret66', name: '第二个想要' })
    const auth = { headers: { Authorization: `Bearer ${second.json.data.token}` } }
    const before = await request(`/api/items/${id}`, auth)
    assert.equal(before.json.data.mineWanted, false)
    assert.equal(before.json.data.wantedCount, 1)

    const secondWant = await request(`/api/items/${id}/wanted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth.headers },
      body: JSON.stringify({ wanted: true }),
    })
    assert.equal(secondWant.json.data.mineWanted, true)
    assert.equal(secondWant.json.data.wantedCount, 2)

    const firstOff = await post(`/api/items/${id}/wanted`, { wanted: false })
    assert.equal(firstOff.json.data.mineWanted, false)
    assert.equal(firstOff.json.data.wantedCount, 1)
    const secondStill = await request(`/api/items/${id}`, auth)
    assert.equal(secondStill.json.data.mineWanted, true)
    const wantedList = await request('/api/items?wanted=1', auth)
    assert.ok(wantedList.json.data.some(row => row.id === id))
  })

  it('下单事务：商品售出、写 sold_items、重复下单 409', async () => {
    const item = await post('/api/items', { title: '下单事务商品', cat: '应援棒', price: 288 })
    const id = item.json.data.id
    const order = await post('/api/orders', { itemId: id })
    assert.equal(order.status, 201)
    assert.equal(order.json.data.status, '待发货')
    assert.equal(order.json.data.itemId, id)

    const list = await request('/api/items')
    assert.ok(!list.json.data.some(row => row.id === id))
    assert.equal((await request(`/api/items/${id}`)).status, 404)
    const boot = await request('/api/bootstrap')
    assert.ok(boot.json.data.soldItems.some(row => row.title === '下单事务商品'))
    assert.equal((await post('/api/orders', { itemId: id })).status, 409)
  })

  it('删除商品改为软下架，物理记录保留', async () => {
    const item = await post('/api/items', { title: '软下架测试', cat: '其他', price: 1 })
    const id = item.json.data.id
    const del = await request(`/api/items/${id}`, { method: 'DELETE' })
    assert.equal(del.status, 200)
    assert.equal((await request(`/api/items/${id}`)).status, 404)
    const list = await request('/api/items')
    assert.ok(!list.json.data.some(row => row.id === id))
  })

  it('图片上传与静态访问', async () => {
    const png = await sharp({
      create: { width: 4, height: 4, channels: 3, background: { r: 255, g: 0, b: 0 } },
    }).png().toBuffer()
    const boundary = '----lf-test-boundary'
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ])
    const res = await fetch(`${BASE}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body,
    })
    assert.equal(res.status, 200)
    const json = await res.json()
    assert.equal(json.code, 200)
    assert.ok(json.data.url.startsWith('/static/uploads/'))
    assert.equal(json.data.width, 4)
    const staticRes = await fetch(BASE + json.data.url)
    assert.equal(staticRes.status, 200)
    assert.equal(staticRes.headers.get('content-type'), 'image/png')

    // 非图片文件拒绝
    const bad = await fetch(`${BASE}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\nhello\r\n--${boundary}--\r\n`),
    })
    assert.equal(bad.status, 400)
  })

  it('提交举报与密码登录失败锁定', async () => {
    const report = await post('/api/reports', {
      targetType: 'items', targetId: '1001', reason: '测试举报',
    })
    assert.equal(report.status, 201)
    assert.equal(report.json.data.status, 'pending')

    const email = `lock${Date.now()}@example.com`
    await post('/api/auth/register', { email, code: '888666', password: 'secret66', name: '锁定测试' })
    for (let i = 0; i < 5; i++) {
      const wrong = await post('/api/auth/login', { email, password: 'wrong-password' })
      assert.equal(wrong.status, 400)
    }
    const blocked = await post('/api/auth/login', { email, password: 'secret66' })
    assert.equal(blocked.status, 429)
  })

  it('用户搜索返回完整 base64 头像，用户主页可查看 TA 的在售闲置', async () => {
    // 构造一张压缩后仍远超 500 字符的头像，验证不再被截断成文字占位
    const raw = Buffer.alloc(320 * 320 * 3)
    for (let i = 0; i < raw.length; i++) {
      raw[i] = (i * 37 + Math.floor(i / 7)) % 256
    }
    const png = await sharp(raw, { raw: { width: 320, height: 320, channels: 3 } }).png().toBuffer()
    const profile = await put('/api/profile', {
      name: '头像测试',
      bio: '主页简介',
      avatar: `data:image/png;base64,${png.toString('base64')}`,
    })
    assert.equal(profile.status, 200)

    const search = await request('/api/users/search?q=头像测试')
    assert.equal(search.status, 200)
    const hit = search.json.data.find(user => user.name === '头像测试')
    assert.ok(hit)
    assert.ok(hit.avatar.startsWith('data:image/jpeg;base64,'))
    assert.ok(hit.avatar.length > 500, 'base64 头像不应被 500 字符上限截断')
    assert.equal(hit.bio, '主页简介')

    const page = await request(`/api/users/${hit.id}`)
    assert.equal(page.status, 200)
    assert.equal(page.json.data.user.name, '头像测试')
    assert.equal(page.json.data.user.avatar, hit.avatar)
    assert.equal(page.json.data.user.onSaleCount, page.json.data.items.length)
    assert.ok(Array.isArray(page.json.data.items))
    assert.ok(page.json.data.items.every(item => item.ownerId === hit.id))
    assert.ok(page.json.data.items.every(item => item.seller === hit.name), '主页商品不能显示成别的虚拟卖家')
    assert.ok(page.json.data.items.every(item => 'wantedCount' in item && 'mineWanted' in item))

    assert.equal((await request('/api/users/999999')).status, 404)
  })
})
