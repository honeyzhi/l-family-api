/**
 * 从图鉴收藏派生「逛逛」商品与动态，保持前后端种子一致。
 *
 *   node scripts/derive-market-content.js
 *
 * 产物：
 *  - frond_end/src/data/market.ts
 *  - back_end_api/src/seed-market.js
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { COLLECTION_CARDS } from '../src/seed-collection.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BACKEND_DIR = join(__dirname, '..')
const REPO_DIR = join(BACKEND_DIR, '..')
const FRONTEND_FILE = join(REPO_DIR, 'frond_end', 'src', 'data', 'market.ts')
const BACKEND_FILE = join(BACKEND_DIR, 'src', 'seed-market.js')

/** 每个品类抽取多少张图做成商品 */
const TARGETS = {
  小卡: 20,
  大王扇: 12,
  发光物: 6,
  应援棒: 4,
}

const PRICE_BASE = {
  小卡: 80,
  大王扇: 100,
  发光物: 90,
  应援棒: 180,
}

const SELLERS = ['小卡收纳中', '糖罐克拉酱', '发光物小铺', '蓝粉卡册主']

const POST_TEMPLATES = [
  { member: '尹净汉', text: '最近收的净汉合集，慢慢整理进卡册啦～', time: '2 小时前' },
  { member: '文俊辉', text: '俊辉的卡真的太耐看了，每一张都想拍对光。', time: '昨天 21:08' },
  { member: '徐明浩', text: '明浩近期收藏整理，蓝粉配色好治愈 💙🩷', time: '12-22' },
  { member: '金珉奎', text: '珉奎的卡面状态都很好，感谢出物的姐妹！', time: '12-20' },
  { member: '全圆佑', text: '圆佑的收藏补了几张，图鉴进度又前进了。', time: '12-18' },
  { member: '李硕珉', text: 'DK 的卡越收越多，快乐也是。', time: '12-15' },
]

function hash(text) {
  let value = 0
  for (const char of text) {
    value = (value * 31 + char.codePointAt(0)) >>> 0
  }
  return value
}

function pickForCategory(category, count) {
  const pool = COLLECTION_CARDS.filter(card => card.album === category)
  if (!pool.length) {
    return []
  }
  const step = Math.max(1, Math.floor(pool.length / count))
  const picked = []
  for (let index = 0; index < pool.length && picked.length < count; index += step) {
    picked.push(pool[index])
  }
  // 数量不够时补齐
  for (const card of pool) {
    if (picked.length >= count) {
      break
    }
    if (!picked.includes(card)) {
      picked.push(card)
    }
  }
  return picked.slice(0, count)
}

function buildItems() {
  const items = []
  let id = 1001

  for (const [category, count] of Object.entries(TARGETS)) {
    const cat = category === '应援棒' ? '发光物' : category
    for (const card of pickForCategory(category, count)) {
      const seed = hash(`${card.id}-${card.name}`)
      const seller = SELLERS[seed % SELLERS.length]
      const mine = seller === '蓝粉卡册主'
      const displayMember = card.member === '团体' ? 'SEVENTEEN' : card.member
      const suffix = category === '应援棒' ? ' 应援棒' : ''
      items.push({
        id: id++,
        title: `${displayMember} ${card.name}${suffix}`.slice(0, 40),
        cat,
        price: PRICE_BASE[category] + (seed % 10) * 20,
        swap: seed % 3 !== 0,
        shipping: seed % 4 === 0 ? '不包邮 ¥12' : '包邮',
        seller,
        img: card.img,
        wanted: !mine && seed % 5 === 0,
        mine,
      })
    }
  }

  return items
}

function buildPosts() {
  return POST_TEMPLATES.map((template, index) => {
    const seed = hash(template.member)
    const images = COLLECTION_CARDS
      .filter(card => card.member === template.member)
      .slice(index % 2, (index % 2) + 3)
      .map(card => card.img)
    return {
      id: 101 + index,
      text: template.text,
      images,
      time: template.time,
      likes: 12 + (seed % 40),
      comments: 2 + (seed % 8),
      liked: index === 0,
    }
  }).filter(post => post.images.length > 0)
}

const items = buildItems()
const posts = buildPosts()

mkdirSync(dirname(FRONTEND_FILE), { recursive: true })

writeFileSync(
  FRONTEND_FILE,
  `// 由 back_end_api/scripts/derive-market-content.js 自动生成，请勿手改
/* eslint-disable */
import type { LfItem, LfPost } from '@/store/lf'

export const COLLECTION_ITEMS: LfItem[] = ${JSON.stringify(items, null, 2)}

export const COLLECTION_POSTS: LfPost[] = ${JSON.stringify(posts, null, 2)}
`,
  'utf8',
)

writeFileSync(
  BACKEND_FILE,
  `// 由 scripts/derive-market-content.js 自动生成，请勿手改
export const MARKET_ITEMS = ${JSON.stringify(items, null, 2)}

export const MARKET_POSTS = ${JSON.stringify(posts, null, 2)}
`,
  'utf8',
)

console.log(`商品：${items.length} 件`)
console.log(`动态：${posts.length} 条`)
console.log(`前端：${FRONTEND_FILE}`)
console.log(`后端：${BACKEND_FILE}`)
