/**
 * AI Knowledge Pipeline - YouTube 収集
 * YouTube Data API v3 + Gemini API で動画内容を分析
 */

/**
 * YouTube から AI関連動画を収集
 */
function collectYouTube() {
  const items = [];
  const cutoffDate = getCutoffDate();

  Logger.log('=== YouTube テスト ===');

  // 1. チャンネルの最新動画を取得
  for (const channel of YOUTUBE_CHANNELS) {
    try {
      const videos = getChannelVideos(channel.channelId, cutoffDate);
      Logger.log(`${channel.name}: ${videos.length}件`);
      for (const video of videos) {
        items.push({
          title: video.title,
          url: `https://www.youtube.com/watch?v=${video.videoId}`,
          source: `YouTube - ${channel.name}`,
          genre: classifyGenre(video.title + ' ' + video.description),
          date: video.publishedAt,
          content: video.description,
          videoId: video.videoId,
        });
      }
      Utilities.sleep(500);
    } catch (e) {
      Logger.log(`⚠️ Channel ${channel.name}: ${e.message}`);
    }
  }

  // 2. キーワード検索で追加収集
  for (const query of YOUTUBE_SEARCH_QUERIES) {
    try {
      const videos = searchYouTube(query, cutoffDate);
      Logger.log(`検索 "${query}": ${videos.length}件`);
      for (const video of videos) {
        if (items.some(i => i.url.includes(video.videoId))) continue;

        items.push({
          title: video.title,
          url: `https://www.youtube.com/watch?v=${video.videoId}`,
          source: `YouTube Search: "${query}"`,
          genre: classifyGenre(video.title + ' ' + video.description),
          date: video.publishedAt,
          content: video.description,
          videoId: video.videoId,
        });
      }
      Utilities.sleep(500);
    } catch (e) {
      Logger.log(`⚠️ Search "${query}": ${e.message}`);
    }
  }

  // 3. 重複除去 & 上限
  const uniqueItems = deduplicateItems(items).slice(0, CONFIG.MAX_ITEMS_PER_SOURCE * 3);

  // 4. Gemini API で動画内容を分析
  Logger.log(`\n=== Gemini 動画分析 (${uniqueItems.length}件) ===`);
  for (let i = 0; i < uniqueItems.length; i++) {
    const item = uniqueItems[i];
    try {
      const analysis = analyzeVideoWithGemini(item.videoId);
      if (analysis) {
        item.content = analysis;
        item.hasVideoAnalysis = true;
        Logger.log(`  ✅ ${i + 1}/${uniqueItems.length} ${item.title.substring(0, 40)}...`);
      } else {
        Logger.log(`  ⏭️ ${i + 1}/${uniqueItems.length} スキップ: ${item.title.substring(0, 40)}...`);
      }
      Utilities.sleep(1500); // Gemini API レート制限対策
    } catch (e) {
      Logger.log(`  ⚠️ Gemini error for "${item.title}": ${e.message}`);
    }
  }

  Logger.log(`取得件数: ${uniqueItems.length}`);
  return uniqueItems;
}

/**
 * チャンネルの最新動画を取得
 */
function getChannelVideos(channelId, afterDate) {
  const url = 'https://www.googleapis.com/youtube/v3/search'
    + `?key=${CONFIG.YOUTUBE_API_KEY}`
    + `&channelId=${channelId}`
    + '&part=snippet'
    + '&type=video'
    + '&order=date'
    + `&publishedAfter=${afterDate.toISOString()}`
    + `&maxResults=${CONFIG.MAX_ITEMS_PER_SOURCE}`;

  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  const data = JSON.parse(response.getContentText());

  if (data.error) {
    throw new Error(data.error.message);
  }

  return (data.items || []).map(item => ({
    videoId: item.id.videoId,
    title: item.snippet.title,
    description: item.snippet.description,
    publishedAt: item.snippet.publishedAt,
  }));
}

/**
 * YouTube キーワード検索
 */
function searchYouTube(query, afterDate) {
  const url = 'https://www.googleapis.com/youtube/v3/search'
    + `?key=${CONFIG.YOUTUBE_API_KEY}`
    + `&q=${encodeURIComponent(query)}`
    + '&part=snippet'
    + '&type=video'
    + '&order=relevance'
    + `&publishedAfter=${afterDate.toISOString()}`
    + '&maxResults=5'
    + '&relevanceLanguage=en';

  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  const data = JSON.parse(response.getContentText());

  if (data.error) {
    throw new Error(data.error.message);
  }

  return (data.items || []).map(item => ({
    videoId: item.id.videoId,
    title: item.snippet.title,
    description: item.snippet.description,
    publishedAt: item.snippet.publishedAt,
  }));
}

/**
 * Gemini API で YouTube 動画の内容を分析
 * @param {string} videoId - YouTube動画ID
 * @returns {string|null} 分析結果テキスト or null
 */
function analyzeVideoWithGemini(videoId) {
  if (!CONFIG.GEMINI_API_KEY) {
    Logger.log('⚠️ GEMINI_API_KEY が未設定です');
    return null;
  }

  const youtubeUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const payload = {
    contents: [{
      parts: [
        {
          fileData: {
            fileUri: youtubeUrl,
            mimeType: 'video/*',
          },
        },
        {
          text: `この動画の内容を分析し、以下の情報を日本語で抽出してください。

## 抽出してほしい情報:
1. 動画の主なトピック・テーマ
2. 紹介されているツール、サービス、技術
3. 具体的な手順、ワークフロー、Tips（あれば）
4. 重要なポイントや結論

## 出力形式:
- 箇条書きで簡潔に
- 実践的な情報を優先
- 3000文字以内で

動画の内容が AI ツール活用に関係ない場合は「SKIP」とだけ返してください。`,
        },
      ],
    }],
    generationConfig: {
      maxOutputTokens: 2048,
      temperature: 0.3,
    },
  };

  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${CONFIG.GEMINI_MODEL}:generateContent?key=${CONFIG.GEMINI_API_KEY}`;

  const response = UrlFetchApp.fetch(apiUrl, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  const status = response.getResponseCode();

  if (status === 429) {
    Logger.log('  ⏳ Gemini rate limited, waiting 15s...');
    Utilities.sleep(15000);
    return analyzeVideoWithGemini(videoId); // 1回リトライ
  }

  if (status !== 200) {
    const errorText = response.getContentText().substring(0, 300);
    throw new Error(`Gemini API error ${status}: ${errorText}`);
  }

  const data = JSON.parse(response.getContentText());

  // レスポンスからテキストを抽出
  const candidates = data.candidates;
  if (!candidates || candidates.length === 0) return null;

  const parts = candidates[0].content && candidates[0].content.parts;
  if (!parts || parts.length === 0) return null;

  const text = parts.map(p => p.text || '').join('\n').trim();

  if (text === 'SKIP' || text.startsWith('SKIP')) return null;

  return text;
}

/**
 * テスト: Gemini で1本の動画を分析
 */
function testGeminiVideoAnalysis() {
  const videoId = 'kjo_Ol9jgmo'; // テスト用動画ID
  Logger.log(`Testing Gemini analysis for: https://www.youtube.com/watch?v=${videoId}`);

  const result = analyzeVideoWithGemini(videoId);
  if (result) {
    Logger.log('=== 分析結果 ===');
    Logger.log(result);
  } else {
    Logger.log('分析結果なし（SKIPまたはエラー）');
  }
}
