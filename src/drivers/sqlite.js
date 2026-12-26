import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { DATA_DIR, DB_FILE } from '../paths.js'

/** SQLite 只接受 number/string/null/bigint/Buffer，把 boolean/undefined 归一化 */
function bindable(value) {
  if (typeof value === 'boolean') {
    return value ? 1 : 0
  }
  if (value === undefined) {
    return null
  }
  return value
}

export function createSqliteDriver() {
  mkdirSync(DATA_DIR, { recursive: true })
  const db = new DatabaseSync(DB_FILE)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')

  return {
    dialect: 'sqlite',
    file: DB_FILE,
    exec(sql) {
      db.exec(sql)
    },
    async all(sql, ...params) {
      return db.prepare(sql).all(...params.map(bindable))
    },
    async get(sql, ...params) {
      return db.prepare(sql).get(...params.map(bindable))
    },
    async run(sql, ...params) {
      // 带 RETURNING 的语句交给 all()，与 Postgres 行为保持一致
      if (/\breturning\b/i.test(sql)) {
        const rows = db.prepare(sql).all(...params.map(bindable))
        return { changes: rows.length, lastInsertRowid: Number(rows[0]?.id) }
      }
      const result = db.prepare(sql).run(...params.map(bindable))
      return {
        changes: Number(result.changes),
        lastInsertRowid: Number(result.lastInsertRowid),
      }
    },
    async transaction(fn) {
      db.exec('BEGIN')
      try {
        const result = await fn()
        db.exec('COMMIT')
        return result
      }
      catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    async close() {
      db.close()
    },
  }
}
