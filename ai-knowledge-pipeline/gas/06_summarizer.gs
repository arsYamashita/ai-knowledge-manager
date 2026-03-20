/**
 * 06_summarizer.gs — Claude API 要約
 * Anthropic Messages APIを使ってコンテンツを要約・フィルタ
 */

/**
 * Claude APIでコンテンツを要約
 * @param {Object} item - 収集アイテム {title, content, url, source}
 * @return {string} 要約テキスト、または 'SKIP'
 */
function summarizeWithClaude(item) {
  var apiKey = getApiKey('CLAUDE_API_KEY');
  if (!apiKey) {
    throw new Error('CLAUDE_API_KEY が設定されていません');
  }

  var userMessage = [
    '以下のコンテンツを分析してください。',
    '',
    'タイトル: ' + item.title,
    'ソース: ' + item.source,
    'URL: ' + item.url,
    '',
    '--- コンテンツ ---',
    item.content || item.description || item.title,
    '--- ここまで ---'
  ].join('\n');

  var payload = {
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1500,
    messages: [
      {
        role: 'user',
        content: SUMMARIZE_PROMPT + '\n\n' + userMessage
      }
    ]
  };

  var options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  var response = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', options);
  var statusCode = response.getResponseCode();

  // 429エラー時は30秒待ってリトライ（1回のみ）
  if (statusCode === 429) {
    Logger.log('レート制限: 30秒待機してリトライ');
    Utilities.sleep(30000);
    response = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', options);
    statusCode = response.getResponseCode();
  }

  if (statusCode !== 200) {
    throw new Error('Claude API エラー: HTTP ' + statusCode + ' - ' + response.getContentText());
  }

  var result = JSON.parse(response.getContentText());
  var text = '';

  // content[].text を結合
  if (result.content && result.content.length > 0) {
    for (var i = 0; i < result.content.length; i++) {
      if (result.content[i].type === 'text') {
        text += result.content[i].text;
      }
    }
  }

  // "SKIP" で始まる場合
  if (text.trim().toUpperCase().indexOf('SKIP') === 0) {
    return 'SKIP';
  }

  return text.trim();
}
