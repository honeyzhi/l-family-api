/**
 * 生成登录页 logo 与网站 favicon（蓝粉双卡片图标）：
 *   node scripts/generate-logo.js
 * 输出：
 *   frond_end/src/static/images/lf/logo-auth.png
 *   frond_end/favicon.ico
 *   frond_end/favicon.png
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FRONT_DIR = join(__dirname, '..', '..', 'frond_end')
const OUT = join(FRONT_DIR, 'src', 'static', 'images', 'lf', 'logo-auth.png')

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="260" viewBox="0 0 720 260">
  <defs>
    <linearGradient id="word" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#7FA8F5"/>
      <stop offset="48%" stop-color="#A9C4FA"/>
      <stop offset="52%" stop-color="#F5B8C9"/>
      <stop offset="100%" stop-color="#E88FAA"/>
    </linearGradient>
  </defs>

  <!-- 蓝色卡片 -->
  <g transform="translate(52 54) rotate(-10 46 64)">
    <rect x="0" y="0" width="92" height="128" rx="14" fill="#EAF3FF" stroke="#7FA8F5" stroke-width="5"/>
    <path d="M46 46c-11-13-31-4-26 11 3 11 26 26 26 26s23-15 26-26c5-15-15-24-26-11z" fill="#7FA8F5"/>
  </g>

  <!-- 粉色卡片 -->
  <g transform="translate(108 70) rotate(8 46 64)">
    <rect x="0" y="0" width="92" height="128" rx="14" fill="#FFEEF3" stroke="#F0A8BD" stroke-width="5"/>
    <path d="M46 46c-11-13-31-4-26 11 3 11 26 26 26 26s23-15 26-26c5-15-15-24-26-11z" fill="#F0A8BD"/>
  </g>

  <text x="242" y="132" font-family="Segoe UI, Arial, sans-serif" font-size="76" font-weight="700" fill="url(#word)">L-FAMILY</text>
  <text x="246" y="176" font-family="Segoe UI, Arial, sans-serif" font-size="22" letter-spacing="7" fill="#B27086">FAN COLLECTION</text>
</svg>
`

mkdirSync(dirname(OUT), { recursive: true })
await sharp(Buffer.from(svg)).png().toFile(OUT)
console.log(`logo 已生成：${OUT}`)

// 网站图标：蓝粉渐变圆角底 + 双卡片爱心，与登录页 logo 同源
const iconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#E6F0FF"/>
      <stop offset="50%" stop-color="#F5F8FF"/>
      <stop offset="100%" stop-color="#FFE9F0"/>
    </linearGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#9DBDF8"/>
      <stop offset="100%" stop-color="#F3A9BE"/>
    </linearGradient>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="58" fill="url(#bg)"/>
  <rect x="8" y="8" width="240" height="240" rx="58" fill="none" stroke="url(#ring)" stroke-width="6"/>
  <g transform="translate(-7.5 -7.5) scale(1.08)">
    <g transform="translate(52 54) rotate(-10 46 64)">
      <rect x="0" y="0" width="92" height="128" rx="14" fill="#EAF3FF" stroke="#7FA8F5" stroke-width="6"/>
      <path d="M46 46c-11-13-31-4-26 11 3 11 26 26 26 26s23-15 26-26c5-15-15-24-26-11z" fill="#7FA8F5"/>
    </g>
    <g transform="translate(108 70) rotate(8 46 64)">
      <rect x="0" y="0" width="92" height="128" rx="14" fill="#FFEEF3" stroke="#F0A8BD" stroke-width="6"/>
      <path d="M46 46c-11-13-31-4-26 11 3 11 26 26 26 26s23-15 26-26c5-15-15-24-26-11z" fill="#F0A8BD"/>
    </g>
  </g>
</svg>
`

/** 把多张 PNG 打成一个多尺寸 ICO（现代浏览器支持 PNG 帧） */
function buildIco(pngEntries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngEntries.length, 4)
  const directory = Buffer.alloc(16 * pngEntries.length)
  let offset = 6 + directory.length
  pngEntries.forEach(({ size, data }, index) => {
    const base = index * 16
    directory.writeUInt8(size >= 256 ? 0 : size, base)
    directory.writeUInt8(size >= 256 ? 0 : size, base + 1)
    directory.writeUInt8(0, base + 2)
    directory.writeUInt8(0, base + 3)
    directory.writeUInt16LE(1, base + 4)
    directory.writeUInt16LE(32, base + 6)
    directory.writeUInt32LE(data.length, base + 8)
    directory.writeUInt32LE(offset, base + 12)
    offset += data.length
  })
  return Buffer.concat([header, directory, ...pngEntries.map(entry => entry.data)])
}

const iconBuffer = Buffer.from(iconSvg)
const icoSizes = [16, 32, 48, 64]
const icoEntries = await Promise.all(icoSizes.map(async size => ({
  size,
  data: await sharp(iconBuffer).resize(size, size).png().toBuffer(),
})))
const icoOut = join(FRONT_DIR, 'favicon.ico')
writeFileSync(icoOut, buildIco(icoEntries))
console.log(`favicon.ico 已生成：${icoOut}`)

const pngOut = join(FRONT_DIR, 'favicon.png')
await sharp(iconBuffer).resize(64, 64).png().toFile(pngOut)
console.log(`favicon.png 已生成：${pngOut}`)
