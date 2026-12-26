import { all, close, initSchema } from '../src/db.js'
import { normalizeItemSellers } from '../src/normalize-sellers.js'

initSchema()

const before = await all(`
  SELECT i.seller, count(*) AS c
  FROM items i JOIN users u ON u.id = i.owner_id
  WHERE i.seller IS NULL OR i.seller <> u.name
  GROUP BY i.seller
  ORDER BY c DESC
`)
if (before.length) {
  console.log('待修正的虚拟卖家名：', before.map(row => `${row.seller || '(空)'} × ${row.c}`).join('、'))
}

const changed = await normalizeItemSellers()
console.log(changed ? `已把 ${changed} 件商品的卖家名归一为所属真实用户昵称` : '商品卖家名已全部与所属用户一致，无需修正')

const after = await all(`
  SELECT i.seller, count(*) AS c FROM items i JOIN users u ON u.id = i.owner_id GROUP BY i.seller ORDER BY c DESC
`)
console.log('当前卖家名分布：', after.map(row => `${row.seller} × ${row.c}`).join('、') || '(无商品)')

await close()
