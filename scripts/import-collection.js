/**
 * 把「图片/」里收集的图片全部导入前端图鉴：
 *  1. 递归扫描 图片/（按成员、品类分目录）
 *  2. 去重、压缩到 560px 宽的 JPEG，输出到 frond_end/src/static/images/lf/collection/
 *  3. 生成前端目录 frond_end/src/data/collection.ts
 *     和后端种子 back_end_api/src/seed-collection.js
 *
 *   node scripts/import-collection.js
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BACKEND_DIR = join(__dirname, '..')
const REPO_DIR = join(BACKEND_DIR, '..')
const SOURCE_DIR = join(REPO_DIR, '图片')
const OUTPUT_DIR = join(REPO_DIR, 'frond_end', 'src', 'static', 'images', 'lf', 'collection')
const FRONTEND_CATALOG = join(REPO_DIR, 'frond_end', 'src', 'data', 'collection.ts')
const BACKEND_CATALOG = join(BACKEND_DIR, 'src', 'seed-collection.js')

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp'])
const CATEGORIES = ['小卡', '大王扇', '发光物', '应援棒']

const MEMBER_SLUGS = {
  崔胜澈: 'scoups',
  尹净汉: 'jeonghan',
  洪知秀: 'joshua',
  文俊辉: 'jun',
  权顺荣: 'hoshi',
  全圆佑: 'wonwoo',
  李知勋: 'woozi',
  徐明浩: 'minghao',
  金珉奎: 'mingyu',
  李硕珉: 'dk',
  夫胜宽: 'seungkwan',
  崔瀚率: 'vernon',
  李灿: 'dino',
  橹穆: 'lumu',
  团体: 'group',
}

const CATEGORY_SLUGS = {
  小卡: 'card',
  大王扇: 'fan',
  发光物: 'light',
  应援棒: 'bong',
}

function walk(dir) {
  const result = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      result.push(...walk(full))
    }
    else if (IMAGE_EXTS.has(extname(entry.name).toLowerCase())) {
      result.push(full)
    }
  }
  return result
}

/** 从文件名清理出展示名 */
function cleanName(filename) {
  let name = filename.replace(/\.[^.]+$/, '')
  name = name.replace(/_小红书.*$/u, '')
  name = name.replace(/小红书.*$/u, '')
  name = name.replace(/_\d+_[^_]*$/u, '')
  name = name.replace(/_\d+$/u, '')
  name = name.replace(/\s*\(\d+\)\s*$/u, '')
  name = name.replace(/[_-]+$/u, '')
  name = name.replace(/\s+/g, ' ').trim()
  return (name || '未命名收藏').slice(0, 40)
}

function parseLocation(relPath) {
  const parts = relPath.split(/[\\/]/)
  const catIndex = parts.findIndex(part => CATEGORIES.includes(part))
  const category = catIndex >= 0 ? parts[catIndex] : '小卡'

  let member = '团体'
  if (parts[0] === '橹穆') {
    member = '橹穆'
  }
  else if (catIndex >= 0) {
    const candidate = parts[catIndex + 1] || ''
    const isFile = IMAGE_EXTS.has(extname(candidate).toLowerCase())
    // 「团扇」以及应援棒目录下的散图都归为团体
    member = !isFile && MEMBER_SLUGS[candidate] ? candidate : '团体'
  }
  return { member, category }
}

async function main() {
  if (!existsSync(SOURCE_DIR)) {
    throw new Error(`图片目录不存在：${SOURCE_DIR}`)
  }

  rmSync(OUTPUT_DIR, { recursive: true, force: true })
  mkdirSync(OUTPUT_DIR, { recursive: true })
  mkdirSync(dirname(FRONTEND_CATALOG), { recursive: true })

  const files = walk(SOURCE_DIR).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  const entries = []
  const seenHashes = new Set()
  let duplicates = 0
  let failed = 0
  let outputBytes = 0

  for (const source of files) {
    const relPath = relative(SOURCE_DIR, source)
    try {
      const hash = createHash('sha1').update(readFileSync(source)).digest('hex')
      if (seenHashes.has(hash)) {
        duplicates += 1
        continue
      }
      seenHashes.add(hash)

      const { member, category } = parseLocation(relPath)
      const memberSlug = MEMBER_SLUGS[member] || 'etc'
      const categorySlug = CATEGORY_SLUGS[category] || 'card'
      const index = entries.length + 1
      const filename = `col-${memberSlug}-${categorySlug}-${String(index).padStart(3, '0')}.jpg`
      const target = join(OUTPUT_DIR, filename)

      await sharp(source)
        .rotate()
        .resize({ width: 560, withoutEnlargement: true })
        .jpeg({ quality: 72, mozjpeg: true })
        .toFile(target)

      outputBytes += statSync(target).size
      // 让图鉴保留「想收 / 未拥有」状态：进度不会固定为 100%
      const state = index % 13 === 0 ? 'none' : index % 9 === 0 ? 'wanted' : 'owned'
      entries.push({
        id: `k${String(index).padStart(3, '0')}`,
        name: cleanName(join(relPath).split(/[\\/]/).pop() || ''),
        member,
        album: category,
        meta: `${category} · 收藏实拍`,
        img: `/static/images/lf/collection/${filename}`,
        state,
      })
    }
    catch (error) {
      failed += 1
      console.warn(`[skip] ${relPath}: ${error.message}`)
    }
  }

  const frontendContent = `// 由 back_end_api/scripts/import-collection.js 自动生成，请勿手改
/* eslint-disable */
import type { LfArchiveCard } from '@/store/lf'

export const COLLECTION_CARDS: LfArchiveCard[] = ${JSON.stringify(entries, null, 2)}
`
  writeFileSync(FRONTEND_CATALOG, frontendContent, 'utf8')

  const backendContent = `// 由 scripts/import-collection.js 自动生成，请勿手改
export const COLLECTION_CARDS = ${JSON.stringify(entries, null, 2)}
`
  writeFileSync(BACKEND_CATALOG, backendContent, 'utf8')

  console.log(`源图片：${files.length} 张`)
  console.log(`去重后：${entries.length} 张（重复 ${duplicates}，失败 ${failed}）`)
  console.log(`压缩后体积：${(outputBytes / 1024 / 1024).toFixed(2)} MB`)
  console.log(`前端目录：${FRONTEND_CATALOG}`)
  console.log(`后端种子：${BACKEND_CATALOG}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
