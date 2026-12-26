import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

export const ROOT_DIR = join(__dirname, '..')
export const DATA_DIR = join(ROOT_DIR, 'data')
export const UPLOAD_DIR = join(ROOT_DIR, 'static', 'uploads')
export const DB_FILE = process.env.DB_FILE || join(DATA_DIR, 'l-family.db')
