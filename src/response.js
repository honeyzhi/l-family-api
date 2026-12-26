export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
}

/**
 * 统一响应壳：{ code, msg, data }
 * 前端 http.ts 约定 code 为 0 或 200 时视为成功。
 */
export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...CORS_HEADERS,
  })
  res.end(body)
}

export function ok(res, data = null, msg = 'ok') {
  sendJson(res, 200, { code: 200, msg, data })
}

export function created(res, data) {
  sendJson(res, 201, { code: 200, msg: 'created', data })
}

export function fail(res, status, msg) {
  sendJson(res, status, { code: status, msg, data: null })
}

export function noContent(res) {
  res.writeHead(204, CORS_HEADERS)
  res.end()
}

/** 读取并解析 JSON 请求体（限制 5MB） */
export function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > 5 * 1024 * 1024) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
      }
    })
    req.on('end', () => {
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      }
      catch {
        reject(Object.assign(new Error('请求体不是合法的 JSON'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

/** 业务参数校验失败 */
export class BadRequestError extends Error {
  constructor(message) {
    super(message)
    this.status = 400
  }
}

/** 资源冲突（如名称重复） */
export class ConflictError extends Error {
  constructor(message) {
    super(message)
    this.status = 409
  }
}

export function requireFields(body, fields) {
  for (const field of fields) {
    const value = body?.[field]
    if (value === undefined || value === null || value === '') {
      throw new BadRequestError(`缺少必填参数：${field}`)
    }
  }
}
