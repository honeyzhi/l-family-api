import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPostgresDriver } from './drivers/postgres.js'
import { createSqliteDriver } from './drivers/sqlite.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

/**
 * 数据源选择：
 * - 配置了 SUPABASE_DB_URL / DATABASE_URL → 连接 Supabase Postgres
 * - 否则 → 本地 SQLite（离线开发 / 测试）
 */
const connectionString = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || ''

export const driver = connectionString
  ? createPostgresDriver(connectionString)
  : createSqliteDriver()

export const dialect = driver.dialect

export function all(sql, ...params) {
  return driver.all(sql, ...params)
}

export function get(sql, ...params) {
  return driver.get(sql, ...params)
}

export function run(sql, ...params) {
  return driver.run(sql, ...params)
}

export function transaction(fn) {
  return driver.transaction(fn)
}

export function close() {
  return driver.close()
}

/** SQLite 模式本地建表；Postgres 的表结构由 supabase/migrations 管理 */
export function initSchema() {
  if (dialect !== 'sqlite') {
    return
  }
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8')
  driver.exec(schema)

  // 兼容旧版本地数据库：补上后来新增的排序列
  // （ALTER TABLE 只支持常量默认值，旧数据由 seed:reset 重新生成）
  const migrations = [
    'ALTER TABLE archive_cards ADD COLUMN created_at TEXT NOT NULL DEFAULT \'2026-01-01 00:00:00\'',
    'ALTER TABLE chat_threads ADD COLUMN created_at TEXT NOT NULL DEFAULT \'2026-01-01 00:00:00\'',
    'ALTER TABLE items ADD COLUMN catalog_id TEXT',
    'ALTER TABLE items ADD COLUMN condition TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE items ADD COLUMN attrs TEXT NOT NULL DEFAULT \'{}\'',
    'ALTER TABLE items ADD COLUMN images TEXT NOT NULL DEFAULT \'[]\'',
  ]
  for (const sql of migrations) {
    try {
      driver.exec(sql)
    }
    catch {
      // 列已存在时忽略
    }
  }

  // 旧版 archive_cards 的 CHECK 不含 duplicate 且没有 catalog_id，需要重建表
  // （SQLite 不支持 ALTER CHECK，重建时保留原有个人卡数据与旧 id 格式）
  const tableRow = driver.all("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'archive_cards'")[0]
  if (tableRow && (!tableRow.sql.includes("'duplicate'") || !tableRow.sql.includes('catalog_id'))) {
    driver.exec('BEGIN')
    try {
      driver.exec(`
        CREATE TABLE archive_cards_new (
          id TEXT PRIMARY KEY,
          owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          catalog_id TEXT REFERENCES card_catalog(id) ON DELETE SET NULL,
          name TEXT NOT NULL,
          member TEXT NOT NULL,
          album TEXT NOT NULL,
          meta TEXT NOT NULL DEFAULT '',
          img TEXT NOT NULL DEFAULT '',
          state TEXT NOT NULL DEFAULT 'none' CHECK (state IN ('owned', 'wanted', 'duplicate', 'none')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `)
      driver.exec(`
        INSERT INTO archive_cards_new (id, owner_id, catalog_id, name, member, album, meta, img, state, created_at)
        SELECT id, owner_id, NULL, name, member, album, meta, img, state, created_at FROM archive_cards
      `)
      driver.exec('DROP TABLE archive_cards')
      driver.exec('ALTER TABLE archive_cards_new RENAME TO archive_cards')
      driver.exec('CREATE INDEX IF NOT EXISTS idx_archive_cards_owner_catalog ON archive_cards (owner_id, catalog_id)')
      driver.exec('COMMIT')
    }
    catch (error) {
      driver.exec('ROLLBACK')
      throw error
    }
  }
}
