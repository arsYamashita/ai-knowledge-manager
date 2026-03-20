/**
 * AI Knowledge Pipeline - Claude API 要約
 */

/**
 * Claude API でコンテンツを要約・フィルタ
 * @param {Object} item - 収集したアイテム
 * @returns {string} 要約マークダウン or 'SKIP'
 */
function summarizeWithClaude(item) {
  if (!CONFIG.CLAUDE_API_KEY) {
    throw new Error('CLAUDE_API_KEY is not set. Run setApiKeys() first.');
  }
  
  const prompt = SUMMARIZE_PROMPT
    .replace('{date}', item.date || 'unknown')
    .replace('{source}', item.source || 'unknown')
    .replace('{url}', item.url || '')
    .replace('{genre}', GENRES[item.genre] || item.genre || 'unknown')
    .replace('{content}', buildContentBlock(item));
  
  const payload = {
    model: CONFIG.CLAUDE_MODEL,
    max_tokens: 1500,
    messages: [
      { role: 'user', content: prompt },
    ],
  };
  
  const response = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': CONFIG.CLAUDE_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  
  const status = response.getResponseCode();
  if (status !== 200) {
    const error = response.getContentText();
    // Rate limit の場合はリトライ
    if (status === 429) {
      Logger.log('  ⏳ Rate limited, waiting 30s...');
      Utilities.sleep(30000);
      return summarizeWithClaude(item); // 1回だけリトライ
    }
    throw new Error(`Claude API error ${status}: ${error.substring(0, 200)}`);
  }
  
  const data = JSON.parse(response.getContentText());
  const text = data.content
    .filter(c => c.type === 'text')
    .map(c => c.text)
    .join('\n');
  
  // "SKIP" 判定
  if (text.trim() === 'SKIP' || text.trim().startsWith('SKIP')) {
    return 'SKIP';
  }
  
  return text.trim();
}

/**
 * アイテムからClaude に渡すコンテンツブロックを構築
 */
function buildContentBlock(item) {
  let block = `タイトル: ${item.title}\n`;
  block += `URL: ${item.url}\n`;
  block += `ソース: ${item.source}\n`;
  block += `日付: ${item.date}\n`;
  
  if (item.score) block += `スコア: ${item.score}\n`;
  if (item.numComments) block += `コメント数: ${item.numComments}\n`;
  
  block += `\n--- コンテンツ ---\n`;
  block += item.content || item.title;
  
  return block;
}
