import sharp from 'sharp'
import { BadRequestError } from './response.js'

const AVATAR_SIZE = 320

/**
 * 头像规范化：相册上传的 base64 图片统一裁切压缩成 320x320 JPEG。
 * 原图 base64 可能超过 2MB，写入并随用户信息返回会让接口变慢甚至超时。
 */
export async function normalizeAvatar(input) {
  const value = String(input || '').trim()
  if (!value) {
    return value
  }
  if (!value.startsWith('data:image/')) {
    if (value.length > 512) {
      throw new BadRequestError('头像格式不正确')
    }
    return value
  }
  const commaIndex = value.indexOf(',')
  if (commaIndex === -1 || !/;base64$/i.test(value.slice(0, commaIndex))) {
    throw new BadRequestError('头像格式不正确')
  }
  const buffer = Buffer.from(value.slice(commaIndex + 1), 'base64')
  if (!buffer.length) {
    throw new BadRequestError('头像图片为空')
  }
  try {
    const compressed = await sharp(buffer)
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'attention' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer()
    return `data:image/jpeg;base64,${compressed.toString('base64')}`
  }
  catch {
    throw new BadRequestError('头像图片无法识别')
  }
}
