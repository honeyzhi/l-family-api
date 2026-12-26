import { getEnabledCategories } from '../seed-categories.js'
import { ok } from '../response.js'

/** 启用品类及其发布表单动态字段定义 */
export function registerCategoryRoutes(router) {
  router.get('/api/categories', async (req, res) => {
    ok(res, await getEnabledCategories())
  })
}
