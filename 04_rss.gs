/**
 * AI Knowledge Pipeline - RSS フィード収集
 */

/**
 * 全RSSフィードから記事を収集
 */
function collectRSS() {
  const items = [];
  const cutoffDate = getCutoffDate();
  
  for (const feed of RSS_FEEDS) {
    try {
      const articles = fetchRSSFeed(feed.url, feed.name, feed.genre, cutoffDate);
      items.push(...articles);
      Utilities.sleep(300);
    } catch (e) {
      Logger.log(`⚠️ RSS ${feed.name}: ${e.message}`);
    }
  }
  
  return items;
}

/**
 * 単一のRSSフィードを取得・パース
 */
function fetchRSSFeed(feedUrl, feedName, genre, cutoffDate) {
  const response = UrlFetchApp.fetch(feedUrl, {
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      'User-Agent': 'AI-Knowledge-Pipeline/1.0',
    },
  });
  
  if (response.getResponseCode() !== 200) {
    throw new Error(`HTTP ${response.getResponseCode()}`);
  }
  
  const xml = response.getContentText();
  const items = [];
  
  try {
    const document = XmlService.parse(xml);
    const root = document.getRootElement();
    const ns = root.getNamespace();
    
    // RSS 2.0 形式
    let entries = [];
    const channel = root.getChild('channel', ns) || root.getChild('channel');
    if (channel) {
      entries = channel.getChildren('item', ns) || channel.getChildren('item') || [];
    }
    
    // Atom 形式
    if (entries.length === 0) {
      const atomNs = XmlService.getNamespace('http://www.w3.org/2005/Atom');
      entries = root.getChildren('entry', atomNs) || root.getChildren('entry') || [];
    }
    
    for (const entry of entries.slice(0, CONFIG.MAX_ITEMS_PER_SOURCE)) {
      const item = parseRSSEntry(entry, feedName, genre);
      if (!item) continue;
      
      // 日付フィルタ
      if (item.dateObj && item.dateObj < cutoffDate) continue;
      
      // 記事本文を取得（URLがあれば）
      if (item.url) {
        try {
          const articleContent = fetchArticleContent(item.url);
          if (articleContent) {
            item.content = articleContent;
          }
        } catch (e) {
          // 記事取得失敗時はdescriptionのまま
        }
      }
      
      items.push(item);
    }
  } catch (e) {
    Logger.log(`  ⚠️ XML parse error for ${feedName}: ${e.message}`);
  }
  
  return items;
}

/**
 * RSS/Atom エントリをパース
 */
function parseRSSEntry(entry, feedName, genre) {
  try {
    const atomNs = XmlService.getNamespace('http://www.w3.org/2005/Atom');
    
    // タイトル
    const title = getElementText(entry, 'title') || 'Untitled';
    
    // URL
    let url = '';
    const linkEl = entry.getChild('link', atomNs) || entry.getChild('link');
    if (linkEl) {
      url = linkEl.getAttribute('href') ? linkEl.getAttribute('href').getValue() : linkEl.getText();
    }
    if (!url) {
      const guidEl = entry.getChild('guid');
      if (guidEl) url = guidEl.getText();
    }
    
    // 日付
    let dateStr = getElementText(entry, 'pubDate')
      || getElementText(entry, 'published')
      || getElementText(entry, 'updated')
      || '';
    let dateObj = null;
    if (dateStr) {
      try { dateObj = new Date(dateStr); } catch (e) {}
    }
    
    // 概要
    const description = getElementText(entry, 'description')
      || getElementText(entry, 'summary')
      || getElementText(entry, 'content')
      || '';
    
    // HTMLタグを除去
    const cleanDescription = description.replace(/<[^>]*>/g, '').trim();
    
    return {
      title: title,
      url: url,
      source: `RSS - ${feedName}`,
      genre: genre,
      date: dateStr,
      dateObj: dateObj,
      content: cleanDescription.substring(0, 5000),
    };
  } catch (e) {
    return null;
  }
}

/**
 * 記事URLから本文を取得（簡易版）
 */
function fetchArticleContent(url) {
  try {
    const response = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { 'User-Agent': 'AI-Knowledge-Pipeline/1.0' },
    });
    
    if (response.getResponseCode() !== 200) return null;
    
    const html = response.getContentText();
    
    // 簡易的にメインコンテンツを抽出
    // <article>, <main>, role="main" 内のテキストを優先
    let content = '';
    
    // article タグ内を取得
    const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
    if (articleMatch) {
      content = articleMatch[1];
    } else {
      // main タグ内を取得
      const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
      if (mainMatch) {
        content = mainMatch[1];
      } else {
        // body 全体からヘッダー・フッター・ナビを除去
        const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
        content = bodyMatch ? bodyMatch[1] : html;
      }
    }
    
    // HTMLタグ除去 + 整形
    content = content
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, '')
      .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, '')
      .replace(/<header[^>]*>[\s\S]*?<\/header>/gi, '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    
    if (content.length > 10000) {
      content = content.substring(0, 10000) + '\n\n[...truncated]';
    }
    
    return content.length > 100 ? content : null;
  } catch (e) {
    return null;
  }
}

/**
 * XMLエレメントからテキストを安全に取得
 */
function getElementText(parent, tagName) {
  try {
    const el = parent.getChild(tagName) || parent.getChild(tagName, parent.getNamespace());
    if (!el) {
      // Atom namespace でも試行
      const atomNs = XmlService.getNamespace('http://www.w3.org/2005/Atom');
      const atomEl = parent.getChild(tagName, atomNs);
      return atomEl ? atomEl.getText() : '';
    }
    return el.getText();
  } catch (e) {
    return '';
  }
}
