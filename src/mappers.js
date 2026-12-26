/** 兼容 Postgres jsonb（已解析）与 SQLite TEXT（需 JSON.parse） */
function parseJson(value, fallback) {
  if (value === null || value === undefined) {
    return fallback
  }
  if (typeof value === 'object') {
    return value
  }
  try {
    return JSON.parse(value)
  }
  catch {
    return fallback
  }
}

export function mapItem(row) {
  if (!row) {
    return null
  }
  const item = {
    id: row.id,
    title: row.title,
    cat: row.cat,
    price: row.price,
    swap: Boolean(row.swap),
    shipping: row.shipping,
    seller: row.seller,
    img: row.img,
    wanted: Boolean(row.wanted),
    mine: Boolean(row.mine),
  }
  if (row.owner_id !== undefined && row.owner_id !== null) {
    item.ownerId = Number(row.owner_id)
  }
  if (row.catalog_id !== undefined) {
    item.catalogId = row.catalog_id
  }
  if (row.condition !== undefined) {
    item.condition = row.condition
  }
  if (row.attrs !== undefined) {
    item.attrs = parseJson(row.attrs, {})
  }
  if (row.images !== undefined) {
    item.images = parseJson(row.images, [])
  }
  return item
}

export function mapSoldItem(row) {
  return { id: row.id, title: row.title, cat: row.cat, price: row.price, seller: row.seller, img: row.img }
}

export function mapArchiveCard(row) {
  const card = { id: row.id, name: row.name, member: row.member, album: row.album, meta: row.meta, img: row.img, state: row.state }
  if (row.catalog_id !== undefined) {
    card.catalogId = row.catalog_id
  }
  return card
}

export function mapOrder(row) {
  if (!row) {
    return null
  }
  return {
    id: row.id,
    title: row.title,
    price: row.price,
    status: row.status,
    seller: row.seller,
    img: row.img,
    action: row.action,
    rating: row.rating,
    review: row.review,
    anonymous: Boolean(row.anonymous),
    itemId: row.item_id,
  }
}

export function mapAddress(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    detail: row.detail,
    short: row.short,
    isDefault: Boolean(row.is_default),
  }
}

export function mapThread(row) {
  return {
    seller: row.seller,
    avatar: row.avatar,
    preview: row.preview,
    time: row.time,
    unread: Boolean(row.unread),
    itemImg: row.item_img,
  }
}

export function mapMessage(row) {
  const message = {
    id: row.id,
    from: row.from_role,
    text: row.text,
    time: row.time,
    kind: row.kind,
  }
  if (row.img) {
    message.img = row.img
  }
  if (row.item_id !== null && row.item_id !== undefined) {
    message.itemId = row.item_id
  }
  if (row.amount !== null && row.amount !== undefined) {
    message.amount = Number(row.amount)
  }
  return message
}

export function mapPost(row) {
  let images = []
  if (Array.isArray(row.images)) {
    // Postgres jsonb 已自动解析
    images = row.images
  }
  else {
    try {
      images = JSON.parse(row.images)
    }
    catch {
      images = []
    }
  }
  return {
    id: row.id,
    text: row.text,
    images,
    time: row.time,
    likes: row.likes,
    comments: row.comments,
    liked: Boolean(row.liked),
  }
}

export function mapReview(row) {
  return {
    id: row.id,
    rating: row.rating,
    text: row.text,
    time: row.time,
    item: row.item,
    anonymous: Boolean(row.anonymous),
    orderId: row.order_id,
  }
}
