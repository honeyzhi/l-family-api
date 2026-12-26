-- 修正历史演示数据：商品卖家名必须与 owner_id 对应的真实用户昵称一致。
-- 早期种子数据把模板虚拟卖家名写进 items.seller，但 owner_id 指向真实账号，
-- 导致用户主页里出现「别的虚拟用户的商品」。幂等，可重复执行。
update public.items i
set seller = u.name
from public.users u
where u.id = i.owner_id
  and i.seller is distinct from u.name;
