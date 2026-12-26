import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dialect, get, initSchema, run } from '../src/db.js'

/**
 * 应用 supabase/migrations 下尚未执行的 Postgres 迁移。
 * SQLite 模式由 src/schema.sql 自动建表，无需执行此处 SQL。
 */
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations')

initSchema()
if (dialect !== 'postgres') {
  console.log('SQLite 模式：表结构由 src/schema.sql 自动维护，无需运行迁移')
  process.exit(0)
}

await run('CREATE TABLE IF NOT EXISTS public.schema_migrations (name text primary key, applied_at timestamptz not null default now())')
const files = readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()
let applied = 0
for (const file of files) {
  if (await get('SELECT 1 AS ok FROM public.schema_migrations WHERE name = ?', file)) {
    continue
  }
  const sql = readFileSync(join(migrationsDir, file), 'utf8')
  await run(sql)
  await run('INSERT INTO public.schema_migrations (name) VALUES (?)', file)
  console.log('已应用迁移：', file)
  applied += 1
}
console.log(applied ? `完成，本次应用 ${applied} 个迁移` : '已完成，没有待应用的迁移')
