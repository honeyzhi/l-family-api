import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { resolveUser } from '../auth.js'
import { UPLOAD_DIR } from '../paths.js'
import { BadRequestError, CORS_HEADERS, fail, ok } from '../response.js'

const MAX_SIZE = 5 * 1024 * 1024
const ALLOWED_FORMATS = { jpeg: 'jpg', png: 'png', webp: 'webp' }
const CONTENT_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('上传文件过大（上限 5MB）'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** 从 multipart/form-data 中提取第一个文件字段 */
function extractFile(buffer, boundary) {
  const delimiter = Buffer.from(`--${boundary}`)
  let pos = buffer.indexOf(delimiter)
  while (pos !== -1) {
    const next = buffer.indexOf(delimiter, pos + delimiter.length)
    if (next === -1) {
      break
    }
    let part = buffer.subarray(pos + delimiter.length, next)
    if (part.subarray(0, 2).toString() === '\r\n') {
      part = part.subarray(2)
    }
    if (part.subarray(-2).toString() === '\r\n') {
      part = part.subarray(0, -2)
    }
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd !== -1) {
      const headers = part.subarray(0, headerEnd).toString('utf8')
      const match = /filename="([^"]+)"/i.exec(headers)
      if (match) {
        return { filename: match[1], data: part.subarray(headerEnd + 4) }
      }
    }
    pos = next
  }
  return null
}

export function registerUploadRoutes(router) {
  // 图片上传：multipart/form-data，字段名 file，jpg/png/webp 且 ≤5MB
  router.post('/api/upload', async (req, res) => {
    await resolveUser(req)
    const contentType = String(req.headers['content-type'] || '')
    const boundary = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType)
    if (!contentType.includes('multipart/form-data') || !boundary) {
      throw new BadRequestError('请使用 multipart/form-data 上传图片')
    }
    const raw = await readRawBody(req, MAX_SIZE + 256 * 1024)
    const file = extractFile(raw, boundary[1] || boundary[2])
    if (!file || !file.data.length) {
      throw new BadRequestError('未收到图片文件')
    }
    if (file.data.length > MAX_SIZE) {
      throw new BadRequestError('单张图片不能超过 5MB')
    }
    let meta
    try {
      meta = await sharp(file.data).metadata()
    }
    catch {
      throw new BadRequestError('图片无法识别')
    }
    const ext = ALLOWED_FORMATS[meta.format]
    if (!ext) {
      throw new BadRequestError('仅支持 jpg / png / webp 图片')
    }
    mkdirSync(UPLOAD_DIR, { recursive: true })
    const name = `${randomUUID()}.${ext}`
    writeFileSync(join(UPLOAD_DIR, name), file.data)
    ok(res, {
      url: `/static/uploads/${name}`,
      filename: name,
      size: file.data.length,
      width: meta.width,
      height: meta.height,
    }, '上传成功')
  })

  // 已上传图片静态访问
  router.get('/static/uploads/:name', async (req, res, { params }) => {
    const name = params.name
    if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(name)) {
      return fail(res, 404, '文件不存在')
    }
    const filePath = join(UPLOAD_DIR, name)
    if (!existsSync(filePath)) {
      return fail(res, 404, '文件不存在')
    }
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[name.split('.').pop()],
      'Cache-Control': 'public, max-age=31536000, immutable',
      ...CORS_HEADERS,
    })
    createReadStream(filePath).pipe(res)
  })
}
