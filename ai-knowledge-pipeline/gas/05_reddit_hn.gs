/**
 * 05_reddit_hn.gs — Reddit + Hacker News 収集
 * Reddit公開JSON API + HN Algolia API（両方APIキー不要）
 */

// === Reddit ===

/**
 * 全サブレディットを巡回して投稿を収集
 * @return {Array} 収集アイテムの配列
 */
function collectReddit() {
  var cutoffDate = getCutoffDate();
  var items = [];

  for (var i = 0; i < REDDIT_SUBREDDITS.length; i++) {
    var sub = REDDIT_SUBREDDITS[i];
    try {
      var subItems = fetchRedditPosts(sub.name, sub.sort, sub.genre, cutoffDate);
      items = items.concat(subItems);
      Logger.log('r/' + sub.name + ': ' + subItems.length + '件');
    } catch (e) {
      Logger.log('Reddit取得エラー (r/' + sub.name + '): ' + e.message);
    }
    // 2秒間隔（Reddit APIの制限対策）
    Utilities.sleep(2000);
  }

  return items.slice(0, CONFIG.MAX_ITEMS_PER_SOURCE);
}

/**
 * Redditサブレディットの投稿を取得
 */
function fetchRedditPosts(subreddit, sort, genre, cutoffDate) {
  var url = 'https://www.reddit.com/r/' + subreddit + '/' + sort + '.json?limit=25';
  var response = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true,
    headers: {
      'User-Agent': 'AI-Knowledge-Pipeline/1.0'
    }
  });

  if (response.getResponseCode() !== 200) {
    throw new Error('HTTP ' + response.getResponseCode());
  }

  var data = JSON.parse(response.getContentText());
  var posts = data.data.children || [];
  var items = [];

  for (var i = 0; i < posts.length; i++) {
    var post = posts[i].data;

    // stickied除外
    if (post.stickied) continue;

    // score<5除外
    if (post.score < 5) continue;

    // 日付フィルタ
    var postDate = new Date(post.created_utc * 1000);
    if (postDate < cutoffDate) continue;

    var content = post.selftext || '';
    if (content.length > 10000) {
      content = content.substring(0, 10000) + '... (truncated)';
    }

    items.push({
      title: post.title,
      url: 'https://www.reddit.com' + post.permalink,
      date: postDate,
      description: content.substring(0, 500),
      content: content || post.title,
      source: 'reddit:r/' + subreddit,
      genre: genre,
      score: post.score,
      numComments: post.num_comments
    });
  }

  return items;
}

// === Hacker News ===

/**
 * Hacker News Algolia APIで検索
 * @return {Array} 収集アイテムの配列
 */
function collectHackerNews() {
  var cutoffDate = getCutoffDate();
  var queries = [
    'Claude AI',
    'ChatGPT tools',
    'AI coding',
    'AI workflow',
    'LLM practical',
    'Suno AI',
    'Cursor IDE'
  ];

  var allItems = [];

  for (var i = 0; i < queries.length; i++) {
    try {
      var items = searchHackerNews(queries[i], cutoffDate);
      allItems = allItems.concat(items);
      Logger.log('HN "' + queries[i] + '": ' + items.length + '件');
    } catch (e) {
      Logger.log('HN検索エラー (' + queries[i] + '): ' + e.message);
    }
    Utilities.sleep(500);
  }

  // URLで重複除去
  allItems = deduplicateItems(allItems);

  // スコア順ソート
  allItems.sort(function(a, b) {
    return (b.score || 0) - (a.score || 0);
  });

  return allItems.slice(0, CONFIG.MAX_ITEMS_PER_SOURCE);
}

/**
 * Hacker News Algolia APIで検索
 */
function searchHackerNews(query, cutoffDate) {
  var timestamp = Math.floor(cutoffDate.getTime() / 1000);
  var url = 'https://hn.algolia.com/api/v1/search'
    + '?query=' + encodeURIComponent(query)
    + '&tags=story'
    + '&numericFilters=points>10,created_at_i>' + timestamp
    + '&hitsPerPage=10';

  var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });

  if (response.getResponseCode() !== 200) {
    throw new Error('HTTP ' + response.getResponseCode());
  }

  var data = JSON.parse(response.getContentText());
  var hits = data.hits || [];
  var items = [];

  for (var i = 0; i < hits.length; i++) {
    var hit = hits[i];
    var articleUrl = hit.url || ('https://news.ycombinator.com/item?id=' + hit.objectID);

    // リンク先記事本文を取得
    var content = '';
    if (hit.url) {
      try {
        content = fetchArticleContent(hit.url) || '';
      } catch (e) {
        content = '';
      }
    }

    items.push({
      title: hit.title,
      url: articleUrl,
      date: new Date(hit.created_at),
      description: hit.title,
      content: content || hit.title,
      source: 'hackernews',
      genre: classifyGenre(hit.title + ' ' + content),
      score: hit.points,
      numComments: hit.num_comments
    });
  }

  return items;
}
