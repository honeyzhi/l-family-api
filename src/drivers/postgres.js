import { AsyncLocalStorage } from 'node:async_hooks'
import pg from 'pg'

const { Pool, types } = pg

// bigint / numeric 默认返回字符串，前端需要 number
types.setTypeParser(20, value => Number(value)) // int8
types.setTypeParser(1700, value => Number(value)) // numeric

/** SQL 里统一写 ?，这里转成 Postgres 的 $1、$2… */
function toPgPlaceholders(sql) {
  let index = 0
  return sql.replace(/\?/g, () => `$${++index}`)
}

/**
 * Supabase / PostgreSQL 驱动。
 * 与 SQLite 驱动保持相同的 all/get/run/transaction 接口。
 */
export function createPostgresDriver(connectionString) {
  const pool = new Pool({ connectionString })
  const als = new AsyncLocalStorage()
  const executor = () => als.getStore() || pool

  return {
    dialect: 'postgres',
    executor,
    async all(sql, ...params) {
      const { rows } = await executor().query(toPgPlaceholders(sql), params)
      return rows
    },
    async get(sql, ...params) {
      const { rows } = await executor().query(toPgPlaceholders(sql), params)
      return rows[0]
    },
    async run(sql, ...params) {
      const result = await executor().query(toPgPlaceholders(sql), params)
      return { changes: result.rowCount, lastInsertRowid: result.rows?.[0]?.id }
    },
    async transaction(fn) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const result = await als.run(client, fn)
        await client.query('COMMIT')
        return result
      }
      catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
      finally {
        client.release()
      }
    },
    async close() {
      await pool.end()
    },
  }
}
