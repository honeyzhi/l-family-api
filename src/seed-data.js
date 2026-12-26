/**
 * 初始数据：与前端 src/store/lf.ts 的本地种子保持一致，
 * 首次启动后端时写入 SQLite，之后以数据库为准。
 */
import { MARKET_ITEMS, MARKET_POSTS } from './seed-market.js'

const IMG = {
  yjhAlwaysHmv: '/static/images/lf/real/yjh-always-hmv.jpg',
  yjhAlwaysSaitama: '/static/images/lf/real/yjh-always-saitama.jpg',
  yjhDreamTokyo: '/static/images/lf/real/yjh-dream-tokyo.jpg',
  yjhMini12Hmv: '/static/images/lf/real/yjh-mini12-hmv.jpg',
  yjhMini12Wvsjp: '/static/images/lf/real/yjh-mini12-wvsjp.jpg',
  yjhThisMan: '/static/images/lf/real/yjh-this-man.jpg',
  yjhBirthday2023: '/static/images/lf/real/yjh-birthday-2023.jpg',
  yjhMini9Wvs: '/static/images/lf/real/yjh-mini9-wvs.jpg',
  lmChulian: '/static/images/lf/real/lm-chulian.jpg',
  lmTianmo: '/static/images/lf/real/lm-tianmo.jpg',
  lmSifu: '/static/images/lf/real/lm-sifu.jpg',
  lmHunka: '/static/images/lf/real/lm-hunka.jpg',
  lmBiye: '/static/images/lf/real/lm-biye.jpg',
  lmDajian: '/static/images/lf/real/lm-dajian.jpg',
  lmLvpai: '/static/images/lf/real/lm-lvpai.jpg',
  lmOv: '/static/images/lf/real/lm-ov.jpg',
  lmOk: '/static/images/lf/real/lm-ok.jpg',
  lmDabaocai: '/static/images/lf/real/lm-dabaocai.jpg',
  lmXiaobaocai: '/static/images/lf/real/lm-xiaobaocai.jpg',
  lmDengpai: '/static/images/lf/real/lm-dengpai.jpg',
  lmToudeng: '/static/images/lf/real/lm-toudeng.jpg',
  lmXiongpai: '/static/images/lf/real/lm-xiongpai.jpg',
  svtBong1: '/static/images/lf/real/svt-bong-1.jpg',
  svtBong2: '/static/images/lf/real/svt-bong-2.jpg',
  svtBong3: '/static/images/lf/real/svt-bong-3.jpg',
  fanYjhA: '/static/images/lf/real/fan-yjh-a.jpg',
  fanMinghao: '/static/images/lf/real/fan-minghao.jpg',
  fanWonwoo: '/static/images/lf/real/fan-wonwoo.jpg',
  fanVernon: '/static/images/lf/real/fan-vernon.jpg',
  fanDk: '/static/images/lf/real/fan-dk.jpg',
  fanSeungkwan: '/static/images/lf/real/fan-seungkwan.jpg',
  fanMingyu: '/static/images/lf/real/fan-mingyu.jpg',
  fanHoshi: '/static/images/lf/real/fan-hoshi.jpg',
  fanJoshua: '/static/images/lf/real/fan-joshua.jpg',
  cardMingyuTuya: '/static/images/lf/real/card-mingyu-tuya.jpg',
  cardMingyuZhitian: '/static/images/lf/real/card-mingyu-zhitian.jpg',
  cardMingyuHot: '/static/images/lf/real/card-mingyu-hot.jpg',
  cardSeungkwanFm: '/static/images/lf/real/card-seungkwan-fm.jpg',
  cardSeungkwanMembership: '/static/images/lf/real/card-seungkwan-membership.jpg',
  cardVernonHeiyan: '/static/images/lf/real/card-vernon-heiyan.jpg',
  cardVernonMini9: '/static/images/lf/real/card-vernon-mini9.jpg',
  cardJoshuaApple: '/static/images/lf/real/card-joshua-apple.jpg',
  cardJoshuaBerry: '/static/images/lf/real/card-joshua-berry.jpg',
  cardMinghaoV8: '/static/images/lf/real/card-minghao-v8.jpg',
  cardMinghaoAlways: '/static/images/lf/real/card-minghao-always.jpg',
  cardScoupsFa: '/static/images/lf/real/card-scoups-fa.jpg',
  cardJunMini12: '/static/images/lf/real/card-jun-mini12.jpg',
  cardHoshiSky: '/static/images/lf/real/card-hoshi-sky.jpg',
  cardWonwooMini12: '/static/images/lf/real/card-wonwoo-mini12.jpg',
  cardWooziGreen: '/static/images/lf/real/card-woozi-green.jpg',
  cardDkDogear: '/static/images/lf/real/card-dk-dogear.jpg',
  cardDinoCurly: '/static/images/lf/real/card-dino-curly.jpg',
  avatarUser: '/static/images/lf/avatar-user.svg',
  avatarSeller: '/static/images/lf/avatar-seller.svg',
  avatarSupport: '/static/images/lf/avatar-support.svg',
}

export const DEMO_USER = {
  username: 'demo',
  password: '123456',
  name: '蓝粉卡册主',
  bio: '主担：尹净汉 · 橹穆双人 | 可换优先',
  avatar: IMG.avatarUser,
  phone: '13800001004',
  email: 'demo@l-family.example',
}

const BASE_ITEMS = [
  { id: 1, title: '尹净汉 ALWAYS YOURS HMV 抽选 小卡', cat: '小卡', price: 280, swap: true, shipping: '包邮', seller: '小卡收纳中', img: IMG.yjhAlwaysHmv, wanted: false, mine: false },
  { id: 2, title: '橹穆 大包菜应援发光物 高亮版', cat: '发光物', price: 188, swap: true, shipping: '包邮', seller: '发光物小铺', img: IMG.lmDabaocai, wanted: true, mine: false },
  { id: 3, title: '尹净汉 mini12 HMV 特典小卡', cat: '小卡', price: 1280, swap: false, shipping: '包邮', seller: '糖罐克拉酱', img: IMG.yjhMini12Hmv, wanted: true, mine: false },
  { id: 4, title: '橹穆 小包菜迷你发光物 便携款', cat: '发光物', price: 128, swap: true, shipping: '不包邮 ¥12', seller: '发光物小铺', img: IMG.lmXiaobaocai, wanted: false, mine: false },
  { id: 5, title: '橹穆 初恋皮小卡 无瑕可拍对光', cat: '小卡', price: 220, swap: true, shipping: '包邮', seller: '蓝粉卡册主', img: IMG.lmChulian, wanted: false, mine: true },
  { id: 6, title: '尹净汉 爱之力大王扇 实物图', cat: '大王扇', price: 168, swap: false, shipping: '不包邮 ¥12', seller: '糖罐克拉酱', img: IMG.fanYjhA, wanted: false, mine: false },
  { id: 7, title: '尹净汉 ALWAYS YOURS 琦玉场限 小卡', cat: '小卡', price: 320, swap: true, shipping: '包邮', seller: '小卡收纳中', img: IMG.yjhAlwaysSaitama, wanted: false, mine: false },
  { id: 8, title: '尹净汉 DREAM 东京场限 小卡', cat: '小卡', price: 210, swap: true, shipping: '包邮', seller: '糖罐克拉酱', img: IMG.yjhDreamTokyo, wanted: true, mine: false },
  { id: 9, title: '橹穆 婚卡 双人卡', cat: '小卡', price: 160, swap: true, shipping: '包邮', seller: '蓝粉卡册主', img: IMG.lmHunka, wanted: false, mine: true },
  { id: 10, title: '橹穆 应援灯牌', cat: '发光物', price: 75, swap: false, shipping: '不包邮 ¥12', seller: '发光物小铺', img: IMG.lmDengpai, wanted: false, mine: false },
  { id: 11, title: '徐明浩 日巡大王扇', cat: '大王扇', price: 210, swap: true, shipping: '包邮', seller: '糖罐克拉酱', img: IMG.fanMinghao, wanted: true, mine: false },
  { id: 12, title: 'SEVENTEEN 三代克拉棒', cat: '发光物', price: 320, swap: false, shipping: '包邮', seller: '发光物小铺', img: IMG.svtBong3, wanted: false, mine: false },
  { id: 13, title: '全圆佑 大王扇', cat: '大王扇', price: 190, swap: true, shipping: '包邮', seller: '小卡收纳中', img: IMG.fanWonwoo, wanted: false, mine: false },
  { id: 14, title: '金珉奎 兔牙奎 小卡', cat: '小卡', price: 90, swap: true, shipping: '包邮', seller: '糖罐克拉酱', img: IMG.cardMingyuTuya, wanted: true, mine: false },
  { id: 15, title: '崔瀚率 大王扇', cat: '大王扇', price: 120, swap: true, shipping: '包邮', seller: '小卡收纳中', img: IMG.fanVernon, wanted: false, mine: false },
  { id: 16, title: '李硕珉 大王扇', cat: '大王扇', price: 150, swap: false, shipping: '不包邮 ¥12', seller: '糖罐克拉酱', img: IMG.fanDk, wanted: false, mine: false },
  { id: 17, title: '夫胜宽 大王扇', cat: '大王扇', price: 110, swap: true, shipping: '包邮', seller: '小卡收纳中', img: IMG.fanSeungkwan, wanted: true, mine: false },
  { id: 18, title: '金珉奎 大王扇', cat: '大王扇', price: 130, swap: false, shipping: '包邮', seller: '糖罐克拉酱', img: IMG.fanMingyu, wanted: false, mine: false },
  { id: 19, title: '权顺荣 大王扇', cat: '大王扇', price: 140, swap: true, shipping: '包邮', seller: '小卡收纳中', img: IMG.fanHoshi, wanted: false, mine: false },
  { id: 20, title: '洪知秀 大王扇', cat: '大王扇', price: 125, swap: true, shipping: '不包邮 ¥12', seller: '糖罐克拉酱', img: IMG.fanJoshua, wanted: false, mine: false },
  { id: 21, title: '橹穆 比耶 小卡', cat: '小卡', price: 120, swap: true, shipping: '包邮', seller: '蓝粉卡册主', img: IMG.lmBiye, wanted: false, mine: true },
  { id: 22, title: '橹穆 搭肩 小卡', cat: '小卡', price: 130, swap: true, shipping: '包邮', seller: '蓝粉卡册主', img: IMG.lmDajian, wanted: false, mine: true },
  { id: 23, title: '尹净汉 THIS MAN 卡包卡', cat: '小卡', price: 150, swap: false, shipping: '包邮', seller: '蓝粉卡册主', img: IMG.yjhThisMan, wanted: false, mine: true },
  { id: 24, title: '洪知秀 苹果刷 小卡', cat: '小卡', price: 80, swap: true, shipping: '包邮', seller: '蓝粉卡册主', img: IMG.cardJoshuaApple, wanted: false, mine: true },
  { id: 25, title: '橹穆 天魔 双人卡', cat: '小卡', price: 100, swap: true, shipping: '包邮', seller: '蓝粉卡册主', img: IMG.lmTianmo, wanted: false, mine: true },
  { id: 26, title: 'SEVENTEEN 二代克拉棒', cat: '发光物', price: 200, swap: false, shipping: '不包邮 ¥12', seller: '蓝粉卡册主', img: IMG.svtBong2, wanted: false, mine: true },
]

export const SEED_SOLD_ITEMS = [
  { title: 'SEVENTEEN 一代克拉棒', cat: '应援棒', price: 226, seller: '蓝粉卡册主', img: IMG.svtBong1 },
  { title: 'SEVENTEEN 二代克拉棒', cat: '应援棒', price: 260, seller: '蓝粉卡册主', img: IMG.svtBong2 },
  { title: 'SEVENTEEN 三代克拉棒', cat: '应援棒', price: 320, seller: '蓝粉卡册主', img: IMG.svtBong3 },
  { title: '橹穆 演唱会头灯', cat: '发光物', price: 95, seller: '蓝粉卡册主', img: IMG.lmToudeng },
  { title: '徐明浩 日巡大王扇', cat: '大王扇', price: 210, seller: '蓝粉卡册主', img: IMG.fanMinghao },
  { title: '全圆佑 大王扇', cat: '大王扇', price: 190, seller: '蓝粉卡册主', img: IMG.fanWonwoo },
  { title: '橹穆 应援灯牌', cat: '发光物', price: 75, seller: '蓝粉卡册主', img: IMG.lmDengpai },
  { title: '橹穆 应援胸牌', cat: '发光物', price: 60, seller: '蓝粉卡册主', img: IMG.lmXiongpai },
]

export { COLLECTION_CARDS as SEED_ARCHIVE_CARDS } from './seed-collection.js'

export const SEED_ORDERS = [
  { id: 'o1', title: '尹净汉 ALWAYS YOURS HMV 抽选 小卡', price: 280, status: '待付款', seller: '小卡收纳中', img: IMG.yjhAlwaysHmv, action: '立即付款' },
  { id: 'o2', title: '橹穆 初恋皮小卡 无瑕可拍对光', price: 220, status: '待发货', seller: '小卡收纳中', img: IMG.lmChulian, action: '提醒发货' },
  { id: 'o3', title: '橹穆 大包菜应援发光物 高亮版', price: 188, status: '待收货', seller: '发光物小铺', img: IMG.lmDabaocai, action: '确认收货' },
  { id: 'o4', title: '尹净汉 DREAM 东京场限 小卡', price: 210, status: '待评价', seller: '糖罐克拉酱', img: IMG.yjhDreamTokyo, action: '去评价' },
  { id: 'o5', title: '橹穆 小包菜迷你发光物 便携款', price: 128, status: '退款中', seller: '发光物小铺', img: IMG.lmXiaobaocai, action: '查看退款进度' },
]

export const SEED_ADDRESSES = [
  { id: 'a1', name: '林小净', phone: '13800001004', detail: '上海市静安区南京西路 1004 号', short: '上海市静安区', isDefault: true },
  { id: 'a2', name: '林小净', phone: '13800001004', detail: '北京市朝阳区三里屯路 19 号', short: '北京市朝阳区', isDefault: false },
]

export const SEED_THREADS = [
  { seller: '小卡收纳中', avatar: IMG.avatarSeller, preview: 'HMV 抽选小卡对光视频已拍好，随时可发~', time: '刚刚', unread: true, itemImg: IMG.yjhAlwaysHmv },
  { seller: '糖罐克拉酱', avatar: IMG.avatarUser, preview: 'HMV 特典走平台顺丰保价，当天发出。', time: '12分钟前', unread: true, itemImg: IMG.yjhMini12Hmv },
  { seller: '发光物小铺', avatar: IMG.avatarSeller, preview: '大包菜电池盒已测试正常高亮。', time: '昨天', unread: true, itemImg: IMG.lmDabaocai },
]

export const SEED_CHATS = {
  小卡收纳中: [
    { from: 'peer', text: '宝子在的，卡片无损，支持平台担保交易~', time: '刚刚' },
  ],
  糖罐克拉酱: [
    { from: 'peer', text: 'HMV 特典是对光好的，支持平台担保交易~', time: '12分钟前' },
  ],
  发光物小铺: [
    { from: 'peer', text: '宝子在的，卡片无损，支持平台担保交易~', time: '昨天' },
  ],
  'L-FAMILY 官方客服': [
    { from: 'peer', text: '您好，这里是 L-FAMILY 官方客服，请问有什么可以帮您？', time: '刚刚' },
  ],
}

export const SEED_SUPPORT_THREAD = {
  seller: 'L-FAMILY 官方客服',
  avatar: IMG.avatarSupport,
  preview: '您好，这里是 L-FAMILY 官方客服，请问有什么可以帮您？',
  time: '刚刚',
  unread: false,
  itemImg: IMG.avatarSupport,
}

export const SEED_SEARCH_HISTORY = ['绿拍', '初恋皮', 'mini12 HMV', '文俊辉 签售卡']

export const SEED_BROWSE_HISTORY = [1, 3, 2, 5]

const BASE_POSTS = [
  {
    text: '今天把收藏都整理进卡册啦，蓝粉配色真的太治愈了 💙🩷',
    images: [IMG.lmTianmo, IMG.lmChulian],
    time: '2 小时前',
    likes: 32,
    comments: 6,
    liked: false,
  },
  {
    text: '新收的 mini12 HMV 特典，卡况完美，感谢出物姐妹～',
    images: [IMG.yjhMini12Hmv],
    time: '昨天 21:08',
    likes: 18,
    comments: 3,
    liked: false,
  },
  {
    text: '克拉棒家族集合！一代到三代都齐了，太有仪式感了。',
    images: [IMG.svtBong1, IMG.svtBong2, IMG.svtBong3],
    time: '12-20',
    likes: 45,
    comments: 9,
    liked: true,
  },
]

export const SEED_REVIEWS = [
  { rating: 5, text: '卡况和描述一致，包装很用心，发货也快！', time: '12-18', item: '初恋皮小卡' },
  { rating: 5, text: '卖家姐妹人很好，还送了小礼物，会回购～', time: '12-12', item: 'mini12 HMV 特典' },
  { rating: 4, text: '整体不错，物流稍微慢了一点。', time: '12-02', item: '大包菜发光物' },
]

// 收藏图派生的商品 / 动态排在最前面
export const SEED_ITEMS = [...MARKET_ITEMS, ...BASE_ITEMS]
export const SEED_POSTS = [...MARKET_POSTS, ...BASE_POSTS]
