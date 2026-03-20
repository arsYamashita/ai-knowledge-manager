/**
 * 04_rss.gs — RSSフィード収集
 * RSS 2.0 と Atom 両対応のパーサー + 記事本文取得
 */

/**
 * 全RSSフィードを巡回して記事を収集
 * @return {Array} 収集アイテムの配列
 */
function collectRSS() {
  var cutoffDate = getCutoffDate();
  var items = [];

  for (var i = 0; i < RSS_FEEDS.length; i++) {
    var feed = RSS_FEEDS[i];
    try {
      var feedItems = fetchRSSFeed(feed.url, feed.name, feed.genre, cutoffDate);
      items = items.concat(feedItems);
      Logger.log(feed.name + ': ' + feedItems.length + '件');
    } catch (e) {
      Logger.log('RSS取得エラー (' + feed.name + '): ' + e.message);
    }
    Utilities.sleep(500);
  }

  return items.slice(0, CONFIG.MAX_ITEMS_PER_SOURCE);
}

/**
 * RSSフィードを取得してパース（RSS 2.0 / Atom 両対応）
 */
function fetchRSSFeed(feedUrl, feedName, genre, cutoffDate) {
  var response = UrlFetchApp.fetch(feedUrl, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) {
    throw new Error('HTTP ' + response.getResponseCode());
  }

  var xml = response.getContentText();
  var document = XmlService.parse(xml);
  var root = document.getRootElement();
  var items = [];

  // RSS 2.0 形式
  var namespace = root.getNamespace();
  var channel = root.getChild('channel', namespace);
  if (channel) {
    var rssItems = channel.getChildren('item', namespace);
    for (var i = 0; i < rssItems.length; i++) {
      var parsed = parseRSSEntry(rssItems[i], feedName, genre, namespace);
      if (parsed && parsed.date >= cutoffDate) {
        items.push(parsed);
      }
    }
    return items;
  }

  // Atom 形式
  var atomNs = XmlService.getNamespace('http://www.w3.org/2005/Atom');
  var entries = root.getChildren('entry', atomNs);
  if (entries && entries.length > 0) {
    for (var j = 0; j < entries.length; j++) {
      var atomParsed = parseAtomEntry(entries[j], feedName, genre, atomNs);
      if (atomParsed && atomParsed.date >= cutoffDate) {
        items.push(atomParsed);
      }
    }
    return items;
  }

  // Namespace無しで再試行
  var plainItems = root.getChildren('item');
  if (plainItems.length === 0 && channel) {
    plainItems = channel.getChildren('item');
  }
  for (var k = 0; k < plainItems.length; k++) {
    var plainParsed = parseRSSEntry(plainItems[k], feedName, genre, null);
    if (plainParsed && plainParsed.date >= cutoffDate) {
      items.push(plainParsed);
    }
  }

  return items;
}

/**
 * RSS 2.0 エントリをパース
 */
function parseRSSEntry(entry, feedName, genre, namespace) {
  try {
    var title = getChildText(entry, 'title', namespace);
    var link = getChildText(entry, 'link', namespace);
    var pubDate = getChildText(entry, 'pubDate', namespace);
    var description = getChildText(entry, 'description', namespace);

    if (!title || !link) return null;

    // HTMLタグ除去
    description = stripHtml(description || '');

    // 記事本文を取得
    var content = fetchArticleContent(link);

    return {
      title: title,
      url: link,
      date: pubDate ? new Date(pubDate) : new Date(),
      description: description,
      content: content || description,
      source: 'rss:' + feedName,
      genre: genre
    };
  } catch (e) {
    Logger.log('RSSエントリパースエラー: ' + e.message);
    return null;
  }
}

/**
 * Atom エントリをパース
 */
function parseAtomEntry(entry, feedName, genre, atomNs) {
  try {
    var title = getChildText(entry, 'title', atomNs);
    var linkEl = entry.getChild('link', atomNs);
    var link = linkEl ? linkEl.getAttribute('href').getValue() : null;
    var updated = getChildText(entry, 'updated', atomNs) || getChildText(entry, 'published', atomNs);
    var summary = getChildText(entry, 'summary', atomNs) || getChildText(entry, 'content', atomNs);

    if (!title || !link) return null;

    summary = stripHtml(summary || '');

    var content = fetchArticleContent(link);

    return {
      title: title,
      url: link,
      date: updated ? new Date(updated) : new Date(),
      description: summary,
      content: content || summary,
      source: 'rss:' + feedName,
      genre: genre
    };
  } catch (e) {
    Logger.log('Atomエントリパースエラー: ' + e.message);
    return null;
  }
}

/**
 * XML要素の子テキストを安全に取得
 */
function getChildText(element, childName, namespace) {
  var child = namespace ? element.getChild(childName, namespace) : element.getChild(childName);
  return child ? child.getText() : null;
}

/**
 * URLから記事本文を簡易取得
 * <article> → <main> → <body> の優先順で抽出
 */
function fetchArticleContent(url) {
  try {
    var response = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true
    });

    if (response.getResponseCode() !== 200) {
      return null;
    }

    var html = response.getContentText();

    // script, style, nav, footer, header を除去
    html = html.replace(/<script[\s\S]*?<\/script>/gi, '');
    html = html.replace(/<style[\s\S]*?<\/style>/gi, '');
    html = html.replace(/<nav[\s\S]*?<\/nav>/gi, '');
    html = html.replace(/<footer[\s\S]*?<\/footer>/gi, '');
    html = html.replace(/<header[\s\S]*?<\/header>/gi, '');

    // <article> → <main> → <body> の優先順で抽出
    var content = '';
    var articleMatch = html.match(/<article[\s\S]*?>([\s\S]*?)<\/article>/i);
    if (articleMatch) {
      content = articleMatch[1];
    } else {
      var mainMatch = html.match(/<main[\s\S]*?>([\s\S]*?)<\/main>/i);
      if (mainMatch) {
        content = mainMatch[1];
      } else {
        var bodyMatch = html.match(/<body[\s\S]*?>([\s\S]*?)<\/body>/i);
        if (bodyMatch) {
          content = bodyMatch[1];
        }
      }
    }

    // HTMLタグ除去
    content = stripHtml(content);

    // 10000文字上限
    if (content.length > 10000) {
      content = content.substring(0, 10000) + '... (truncated)';
    }

    return content || null;

  } catch (e) {
    Logger.log('記事本文取得エラー (' + url + '): ' + e.message);
    return null;
  }
}

/**
 * HTMLタグを除去してプレーンテキストに
 */
function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}
