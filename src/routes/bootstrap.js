import { getAuthUser, resolveUser } from '../auth.js'
import { all } from '../db.js'
import { decorateItemsWithWants } from '../item-wants.js'
import {
  mapAddress,
  mapArchiveCard,
  mapMessage,
  mapOrder,
  mapPost,
  mapReview,
  mapSoldItem,
  mapThread,
} from '../mappers.js'
import { ok } from '../response.js'

/**
 * 一次性拉取前端 store 需要的全部数据（启动时 hydrate）。
 * 各份数据互不依赖，并行查询以缩短云端数据库的网络往返耗时。
 */
export function registerBootstrapRoute(router) {
  router.get('/api/bootstrap', async (req, res) => {
    const [user, loggedIn, itemRows] = await Promise.all([
      resolveUser(req),
      getAuthUser(req),
      all('SELECT * FROM items WHERE status = \'onsale\' ORDER BY created_at DESC, id DESC'),
    ])

    const userId = user.id
    const [
      items,
      soldItemRows,
      archiveCardRows,
      orderRows,
      addressRows,
      threadRows,
      searchHistoryRows,
      browseHistoryRows,
      postRows,
      reviewRows,
    ] = await Promise.all([
      decorateItemsWithWants(itemRows, user),
      all('SELECT * FROM sold_items WHERE owner_id = ? ORDER BY id ASC', userId),
      all('SELECT * FROM archive_cards WHERE owner_id = ? ORDER BY created_at DESC, id DESC', userId),
      all('SELECT * FROM orders WHERE buyer_id = ? ORDER BY created_at DESC, id DESC', userId),
      all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC, id DESC', userId),
      all('SELECT * FROM chat_threads WHERE user_id = ? ORDER BY created_at DESC', userId),
      all('SELECT keyword FROM search_history WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 10', userId),
      all('SELECT item_id FROM browse_history WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 50', userId),
      all('SELECT * FROM posts WHERE user_id = ? ORDER BY id ASC', userId),
      all('SELECT * FROM reviews WHERE user_id = ? ORDER BY id ASC', userId),
    ])

    // 每个会话的消息按卖家归档，同样并发拉取
    const chatThreads = threadRows.map(mapThread)
    const chats = {}
    const messageGroups = await Promise.all(chatThreads.map(thread =>
      all(
        'SELECT * FROM chat_messages WHERE user_id = ? AND seller = ? ORDER BY created_at ASC, id ASC',
        userId,
        thread.seller,
      ),
    ))
    for (const [index, thread] of chatThreads.entries()) {
      chats[thread.seller] = messageGroups[index].map(mapMessage)
    }

    ok(res, {
      userProfile: { name: user.name, bio: user.bio, avatar: user.avatar },
      loggedIn: Boolean(loggedIn),
      items,
      soldItems: soldItemRows.map(mapSoldItem),
      archiveCards: archiveCardRows.map(mapArchiveCard),
      orders: orderRows.map(mapOrder),
      addresses: addressRows.map(mapAddress),
      chatThreads,
      chats,
      searchHistory: searchHistoryRows.map(row => row.keyword),
      browseHistoryIds: browseHistoryRows.map(row => row.item_id),
      posts: postRows.map(mapPost),
      reviews: reviewRows.map(mapReview),
    })
  })
}
