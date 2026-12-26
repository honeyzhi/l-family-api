import { copyFileSync, existsSync, readFileSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import pg from 'pg'
import { DB_FILE } from '../src/paths.js'

/**
 * 把 Supabase（云端）当前数据完整拉回本地 SQLite，便于本机演示时接口毫秒级响应。
 * 用法：node scripts/pull-supabase.js
 * 说明：
 * - 先把云端数据写入临时新库，成功后替换 data/l-family.db，旧库备份为 l-family.db.bak-<时间戳>
 * - 不修改云端数据；执行前请先停掉 3000 端口的 API 进程
 */

function readEnvValue(key) {
  if (process.env[key]) {
    return process.env[key]
  }
  const envPath = join(import.meta.dirname, '..', '.env')
  if (!existsSync(envPath)) {
    return ''
  }
  const rows = readFileSync(envPath, 'utf8').split(/\r?\n/)
  // 优先取未注释的行；.env 里被注释保留的云端连接串也能作为回退来源
  const line = rows.find(row => row.trim().startsWith(`${key}=`))
    || rows.find(row => row.trim().replace(/^#\s*/, '').startsWith(`${key}=`))
  if (!line) {
    return ''
  }
  const raw = line.trim().replace(/^#\s*/, '')
  return raw.slice(raw.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '')
}

const sourceUrl = readEnvValue('SUPABASE_DB_URL') || readEnvValue('DATABASE_URL')
if (!sourceUrl) {
  console.error('没有找到 SUPABASE_DB_URL，无法从云端拉取数据')
  process.exit(1)
}

const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
const tempFile = `${DB_FILE}.new-${stamp}`
if (existsSync(tempFile)) {
  unlinkSync(tempFile)
}

// 1. 在临时文件中按 schema.sql 建表
const sqlite = new DatabaseSync(tempFile)
sqlite.exec('PRAGMA foreign_keys = OFF;')
sqlite.exec(readFileSync(join(import.meta.dirname, '..', 'src', 'schema.sql'), 'utf8'))

// 2. 读云端数据
const pool = new pg.Pool({ connectionString: sourceUrl, statement_timeout: 60000 })
const pgTables = new Set((await pool.query(
  `SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
)).rows.map(row => row.table_name))

const sqliteTables = sqlite
  .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
  .all()
  .map(row => row.name)

// 按外键依赖顺序复制
const ORDER = [
  'users',
  'card_catalog',
  'categories',
  'admin_users',
  'admin_roles',
  'admin_menus',
  'sessions',
  'items',
  'item_wants',
  'sold_items',
  'archive_cards',
  'orders',
  'addresses',
  'chat_threads',
  'chat_messages',
  'search_history',
  'browse_history',
  'posts',
  'reviews',
  'admin_user_roles',
  'admin_role_menus',
  'admin_sessions',
  'admin_audit_logs',
  'reports',
]

function bindable(value) {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0
  }
  if (value instanceof Date) {
    return value.toISOString()
  }
  if (typeof value === 'object' && !Buffer.isBuffer(value)) {
    return JSON.stringify(value)
  }
  if (typeof value === 'bigint') {
    return Number(value)
  }
  return value
}

let copiedTotal = 0
for (const table of ORDER) {
  if (!sqliteTables.includes(table) || !pgTables.has(table)) {
    continue
  }
  const sqliteColumns = new Set(sqlite.prepare(`PRAGMA table_info("${table}")`).all().map(col => col.name))
  const { rows } = await pool.query(`SELECT * FROM "${table}"`)
  if (!rows.length) {
    console.log(`${table}: 0 行`)
    continue
  }
  const columns = Object.keys(rows[0]).filter(name => sqliteColumns.has(name))
  if (!columns.length) {
    console.warn(`${table}: 没有可复制的同名列，跳过`)
    continue
  }
  const columnSql = columns.map(name => `"${name}"`).join(', ')
  const placeholders = columns.map(() => '?').join(', ')
  const insert = sqlite.prepare(`INSERT OR REPLACE INTO "${table}" (${columnSql}) VALUES (${placeholders})`)
  sqlite.exec('BEGIN')
  try {
    for (const row of rows) {
      insert.run(...columns.map(name => bindable(row[name])))
    }
    sqlite.exec('COMMIT')
  }
  catch (error) {
    sqlite.exec('ROLLBACK')
    throw error
  }
  copiedTotal += rows.length
  console.log(`${table}: ${rows.length} 行`)
}

sqlite.close()
await pool.end()

// 3. 替换本地库：旧库改名备份，新库转正
if (existsSync(DB_FILE)) {
  const backup = `${DB_FILE}.bak-${stamp}`
  if (!existsSync(backup)) {
    copyFileSync(DB_FILE, backup)
  }
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${DB_FILE}${suffix}`
    if (existsSync(file)) {
      renameSync(file, `${file}.old-${stamp}`)
    }
  }
  console.log('已备份旧本地库：', backup)
}
renameSync(tempFile, DB_FILE)
console.log(`完成，共复制 ${copiedTotal} 行数据到本地 SQLite：${DB_FILE}`)
