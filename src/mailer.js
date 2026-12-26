import nodemailer from 'nodemailer'

let transporter
let transporterKey = ''

function getMailConfig() {
  const host = process.env.SMTP_HOST || ''
  const port = Number(process.env.SMTP_PORT || 465)
  const user = process.env.SMTP_USER || ''
  const pass = process.env.SMTP_PASS || ''
  return {
    host,
    port,
    secure: String(process.env.SMTP_SECURE ?? 'true') !== 'false',
    user,
    pass,
    from: process.env.SMTP_FROM || user,
  }
}

/** 是否配置了真实发信（QQ 邮箱 SMTP） */
export function isMailConfigured() {
  const config = getMailConfig()
  return Boolean(config.host && config.user && config.pass)
}

function getTransporter() {
  const config = getMailConfig()
  const key = `${config.host}|${config.port}|${config.user}`
  if (!transporter || transporterKey !== key) {
    transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    })
    transporterKey = key
  }
  return transporter
}

/** 发送 6 位邮箱验证码 */
export async function sendVerificationEmail(to, code) {
  const config = getMailConfig()
  const subject = 'L-FAMILY 邮箱验证码'
  const text = `你的 L-FAMILY 验证码是 ${code}，5 分钟内有效。请勿泄露给他人。`
  const html = `
  <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #1f2a44; line-height: 1.6;">
    <h2 style="color: #5b7fe0; margin: 0 0 12px;">L-FAMILY 邮箱验证码</h2>
    <p>你的验证码是：</p>
    <p style="font-size: 30px; font-weight: 700; letter-spacing: 6px; color: #d9668c; margin: 8px 0 16px;">${code}</p>
    <p>验证码 5 分钟内有效，请勿泄露给他人。如非本人操作，请忽略本邮件。</p>
  </div>`
  await getTransporter().sendMail({
    from: config.from,
    to,
    subject,
    text,
    html,
  })
}
