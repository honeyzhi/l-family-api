import { run } from '../db.js'

/** 记录后台管理操作日志（失败不影响主流程） */
export async function writeAuditLog(auth, action, target = '', detail = '') {
  if (!auth?.admin) {
    return
  }
  try {
    await run(
      `INSERT INTO admin_audit_logs (admin_id, admin_name, action, target, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      auth.admin.id,
      auth.admin.name || auth.admin.username,
      action,
      target,
      detail,
      new Date().toISOString(),
    )
  }
  catch (error) {
    console.error('[audit] 写入操作日志失败:', error)
  }
}
