/**
 * AI Knowledge Pipeline - Reddit 収集
 * Reddit の公開 JSON API を使用（API キー不要）
 */

/**
 * Reddit からAI関連投稿を収集
 */
function collectReddit() {
  const items = [];
  
  for (const sub of REDDIT_SUBREDDITS) {
    try {
      const posts = fetchRedditPosts(sub.sub, sub.sort, sub.genre);
      items.push(...posts);
      // Reddit は rate limit が厳しいので長めに待つ
      Utilities.sleep(2000);
    } catch (e) {
      Logger.log(`⚠️ Reddit ${sub.name}: ${e.message}`);
    }
  }
  
  return items;
}

/**
 * Subreddit の投稿を取得
 * 公開JSON API: https://www.reddit.com/r/{sub}/{sort}.json
 */
function fetchRedditPosts(subreddit, sort, genre) {
  const url = `https://www.reddit.com/r/${subreddit}/${sort}.json?limit=${CONFIG.MAX_ITEMS_PER_SOURCE}&t=day`;
  
  const response = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true,
    headers: {
      'User-Agent': 'AI-Knowledge-Pipeline/1.0 (by /u/ai_collector)',
    },
  });
  
  if (response.getResponseCode() !== 200) {
    throw new Error(`HTTP ${response.getResponseCode()}`);
  }
  
  const data = JSON.parse(response.getContentText());
  const posts = data.data.children || [];
  const cutoffDate = getCutoffDate();
  
  return posts
    .filter(p => {
      const post = p.data;
      // 固定投稿・削除済みを除外
      if (post.stickied || post.removed_by_category) return false;
      // スコアが低すぎるものを除外
      if (post.score < 5) return false;
      // 日付フィルタ
      const postDate = new Date(post.created_utc * 1000);
      return postDate >= cutoffDate;
    })
    .map(p => {
      const post = p.data;
      // 投稿本文 + 上位コメントを取得
      let content = post.selftext || '';
      if (post.url && !post.url.includes('reddit.com')) {
        content += `\n\nLinked URL: ${post.url}`;
      }
      
      return {
        title: post.title,
        url: `https://www.reddit.com${post.permalink}`,
        source: `Reddit - r/${subreddit}`,
        genre: genre,
        date: new Date(post.created_utc * 1000).toISOString(),
        content: content.substring(0, 5000),
        score: post.score,
        numComments: post.num_comments,
      };
    });
}

// ===== Hacker News 収集 =====

/**
 * Hacker News から AI 関連記事を収集
 * Algolia Search API（完全無料・キー不要）
 */
function collectHackerNews() {
  const items = [];
  const queries = [
    'Claude AI',
    'ChatGPT tools',
    'AI coding',
    'AI workflow',
    'LLM practical',
    'Suno AI',
    'Cursor IDE',
  ];
  
  const cutoffTimestamp = Math.floor(getCutoffDate().getTime() / 1000);
  
  for (const query of queries) {
    try {
      const posts = searchHackerNews(query, cutoffTimestamp);
      // 重複除去してから追加
      for (const post of posts) {
        if (!items.some(i => i.url === post.url)) {
          items.push(post);
        }
      }
      Utilities.sleep(500);
    } catch (e) {
      Logger.log(`⚠️ HN "${query}": ${e.message}`);
    }
  }
  
  // スコア順にソートして上位を返す
  items.sort((a, b) => (b.score || 0) - (a.score || 0));
  return items.slice(0, CONFIG.MAX_ITEMS_PER_SOURCE * 2);
}

/**
 * Hacker News Algolia API で検索
 */
function searchHackerNews(query, afterTimestamp) {
  const url = `https://hn.algolia.com/api/v1/search_by_date`
    + `?query=${encodeURIComponent(query)}`
    + `&tags=story`
    + `&numericFilters=created_at_i>${afterTimestamp},points>10`
    + `&hitsPerPage=10`;
  
  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  
  if (response.getResponseCode() !== 200) {
    throw new Error(`HTTP ${response.getResponseCode()}`);
  }
  
  const data = JSON.parse(response.getContentText());
  
  return (data.hits || []).map(hit => {
    const articleUrl = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
    
    // リンク先の記事内容を取得
    let content = hit.story_text || '';
    if (hit.url) {
      try {
        const articleContent = fetchArticleContent(hit.url);
        if (articleContent) {
          content = articleContent;
        }
      } catch (e) {
        // 取得失敗時はstory_textのまま
      }
    }
    
    return {
      title: hit.title || 'Untitled',
      url: articleUrl,
      source: 'Hacker News',
      genre: classifyGenre(hit.title + ' ' + (content || '')),
      date: hit.created_at || new Date().toISOString(),
      content: content.substring(0, 5000),
      score: hit.points || 0,
      numComments: hit.num_comments || 0,
      hnUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
    };
  });
}
