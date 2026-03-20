/**
 * 03_youtube.gs — YouTube 収集
 * チャンネル最新動画 + キーワード検索 + 字幕取得
 */

/**
 * YouTubeチャンネルの最新動画 + キーワード検索を実行
 * @return {Array} 収集アイテムの配列
 */
function collectYouTube() {
  var apiKey = getApiKey('YOUTUBE_API_KEY');
  if (!apiKey) {
    Logger.log('YOUTUBE_API_KEY が設定されていません');
    return [];
  }

  var cutoffDate = getCutoffDate();
  var afterDate = Utilities.formatDate(cutoffDate, 'UTC', "yyyy-MM-dd'T'HH:mm:ss'Z'");
  var items = [];

  // チャンネルの最新動画を取得
  for (var i = 0; i < YOUTUBE_CHANNELS.length; i++) {
    try {
      var channelItems = getChannelVideos(YOUTUBE_CHANNELS[i].id, afterDate, apiKey);
      items = items.concat(channelItems);
      Logger.log(YOUTUBE_CHANNELS[i].name + ': ' + channelItems.length + '件');
    } catch (e) {
      Logger.log('チャンネル取得エラー (' + YOUTUBE_CHANNELS[i].name + '): ' + e.message);
    }
    Utilities.sleep(500);
  }

  // キーワード検索
  for (var j = 0; j < YOUTUBE_SEARCH_QUERIES.length; j++) {
    try {
      var searchItems = searchYouTube(YOUTUBE_SEARCH_QUERIES[j], afterDate, apiKey);
      items = items.concat(searchItems);
      Logger.log('検索 "' + YOUTUBE_SEARCH_QUERIES[j] + '": ' + searchItems.length + '件');
    } catch (e) {
      Logger.log('検索エラー (' + YOUTUBE_SEARCH_QUERIES[j] + '): ' + e.message);
    }
    Utilities.sleep(500);
  }

  // 字幕を取得
  for (var k = 0; k < items.length; k++) {
    try {
      var transcript = getYouTubeTranscript(items[k].videoId);
      if (transcript) {
        items[k].content = transcript;
      } else {
        items[k].content = items[k].description || '';
      }
    } catch (e) {
      Logger.log('字幕取得エラー (' + items[k].title + '): ' + e.message);
      items[k].content = items[k].description || '';
    }
    Utilities.sleep(300);
  }

  return items.slice(0, CONFIG.MAX_ITEMS_PER_SOURCE);
}

/**
 * チャンネルの最新動画を取得
 */
function getChannelVideos(channelId, afterDate, apiKey) {
  var url = 'https://www.googleapis.com/youtube/v3/search'
    + '?part=snippet'
    + '&channelId=' + channelId
    + '&type=video'
    + '&order=date'
    + '&publishedAfter=' + afterDate
    + '&maxResults=' + CONFIG.MAX_ITEMS_PER_SOURCE
    + '&key=' + apiKey;

  var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var data = JSON.parse(response.getContentText());

  if (data.error) {
    throw new Error(data.error.message);
  }

  return (data.items || []).map(function(item) {
    return {
      title: item.snippet.title,
      url: 'https://www.youtube.com/watch?v=' + item.id.videoId,
      videoId: item.id.videoId,
      description: item.snippet.description,
      date: item.snippet.publishedAt,
      source: 'youtube',
      genre: classifyGenre(item.snippet.title + ' ' + item.snippet.description)
    };
  });
}

/**
 * YouTubeキーワード検索
 */
function searchYouTube(query, afterDate, apiKey) {
  var url = 'https://www.googleapis.com/youtube/v3/search'
    + '?part=snippet'
    + '&q=' + encodeURIComponent(query)
    + '&type=video'
    + '&order=relevance'
    + '&publishedAfter=' + afterDate
    + '&maxResults=5'
    + '&key=' + apiKey;

  var response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var data = JSON.parse(response.getContentText());

  if (data.error) {
    throw new Error(data.error.message);
  }

  return (data.items || []).map(function(item) {
    return {
      title: item.snippet.title,
      url: 'https://www.youtube.com/watch?v=' + item.id.videoId,
      videoId: item.id.videoId,
      description: item.snippet.description,
      date: item.snippet.publishedAt,
      source: 'youtube',
      genre: classifyGenre(item.snippet.title + ' ' + item.snippet.description)
    };
  });
}

/**
 * YouTube字幕を取得
 * 動画ページHTMLからcaptionTracks JSONを正規表現で抽出
 */
function getYouTubeTranscript(videoId) {
  try {
    var pageUrl = 'https://www.youtube.com/watch?v=' + videoId;
    var response = UrlFetchApp.fetch(pageUrl, {
      muteHttpExceptions: true,
      headers: {
        'Accept-Language': 'ja,en;q=0.9'
      }
    });
    var html = response.getContentText();

    // captionTracks JSONを正規表現で抽出
    var captionMatch = html.match(/"captionTracks"\s*:\s*(\[.*?\])/);
    if (!captionMatch) {
      Logger.log('字幕トラックが見つかりません: ' + videoId);
      return null;
    }

    var captionTracks;
    try {
      captionTracks = JSON.parse(captionMatch[1]);
    } catch (e) {
      Logger.log('字幕JSONパースエラー: ' + videoId);
      return null;
    }

    if (!captionTracks || captionTracks.length === 0) {
      return null;
    }

    // 日本語字幕優先 → 英語 → 最初のトラック
    var selectedTrack = null;
    for (var i = 0; i < captionTracks.length; i++) {
      if (captionTracks[i].languageCode === 'ja') {
        selectedTrack = captionTracks[i];
        break;
      }
    }
    if (!selectedTrack) {
      for (var j = 0; j < captionTracks.length; j++) {
        if (captionTracks[j].languageCode === 'en') {
          selectedTrack = captionTracks[j];
          break;
        }
      }
    }
    if (!selectedTrack) {
      selectedTrack = captionTracks[0];
    }

    // baseUrlから字幕XMLを取得
    var captionUrl = selectedTrack.baseUrl;
    if (!captionUrl) {
      return null;
    }

    // URLのエスケープを解除
    captionUrl = captionUrl.replace(/\\u0026/g, '&');

    var captionResponse = UrlFetchApp.fetch(captionUrl, { muteHttpExceptions: true });
    var captionXml = captionResponse.getContentText();

    // XMLをパースしてテキスト抽出
    var document = XmlService.parse(captionXml);
    var root = document.getRootElement();
    var texts = root.getChildren('text');

    var transcript = '';
    for (var k = 0; k < texts.length; k++) {
      var text = texts[k].getText();
      // HTMLエンティティをデコード
      text = decodeHtmlEntities(text);
      transcript += text + ' ';
    }

    transcript = transcript.trim();

    // 15000文字を超える場合はtruncate
    if (transcript.length > 15000) {
      transcript = transcript.substring(0, 15000) + '... (truncated)';
    }

    return transcript;

  } catch (e) {
    Logger.log('字幕取得例外: ' + videoId + ' - ' + e.message);
    return null;
  }
}

/**
 * HTMLエンティティをデコード
 */
function decodeHtmlEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&apos;/g, "'");
}
