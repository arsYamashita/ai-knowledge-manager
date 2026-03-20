/**
 * AI Knowledge Pipeline - ストレージ & ユーティリティ
 */

// ===== Google Drive 保存 =====

/**
 * 要約をジャンル別にGoogle Driveに保存
 * フォルダ構造:
 *   AI-Knowledge-Pipeline/
 *     ├── AI-Tools-General/
 *     │   └── 2026-03-16_tools.md
 *     ├── AI-x-AppDev/
 *     │   └── 2026-03-16_dev.md
 *     ├── AI-x-Marketing/
 *     │   └── 2026-03-16_marketing.md
 *     ├── AI-x-Creative/
 *     │   └── 2026-03-16_creative.md
 *     └── _logs/
 *         └── collection_log.json
 */
function saveToDrive(summaries) {
  const rootFolder = getOrCreateRootFolder();
  const today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  let savedCount = 0;
  
  // ジャンル別にグルーピング
  const byGenre = {};
  for (const item of summaries) {
    const genreKey = item.genre || 'tools';
    const genreName = GENRES[genreKey] || GENRES.tools;
    if (!byGenre[genreName]) byGenre[genreName] = [];
    byGenre[genreName].push(item);
  }
  
  // 各ジャンルフォルダにMarkdownファイルを保存
  for (const [genreName, items] of Object.entries(byGenre)) {
    if (items.length === 0) continue;
    
    const genreFolder = getOrCreateSubFolder(rootFolder, genreName);
    
    // 日付ファイル名
    const fileName = `${today}_${genreName}.md`;
    
    // Markdown を構築
    let markdown = `# AI Knowledge Digest - ${genreName}\n`;
    markdown += `> 収集日: ${today} | ${items.length}件の実践情報\n\n`;
    markdown += `---\n\n`;
    
    for (const item of items) {
      markdown += item.summary + '\n\n---\n\n';
    }
    
    // 既存ファイルがあれば追記、なければ新規作成
    const existingFiles = genreFolder.getFilesByName(fileName);
    if (existingFiles.hasNext()) {
      const file = existingFiles.next();
      const existingContent = file.getBlob().getDataAsString();
      file.setContent(existingContent + '\n\n' + markdown);
    } else {
      genreFolder.createFile(fileName, markdown, MimeType.PLAIN_TEXT);
    }
    
    savedCount += items.length;
    Logger.log(`  📁 ${genreName}: ${items.length} items saved`);
  }
  
  return savedCount;
}

/**
 * ルートフォルダを取得または作成
 */
function getOrCreateRootFolder() {
  if (CONFIG.DRIVE_FOLDER_ID) {
    try {
      return DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
    } catch (e) {
      Logger.log(`⚠️ Configured folder not found, creating new one`);
    }
  }
  
  // フォルダ名で検索
  const folderName = 'AI-Knowledge-Pipeline';
  const folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  
  // 新規作成
  const folder = DriveApp.createFolder(folderName);
  Logger.log(`📂 Created root folder: ${folder.getUrl()}`);
  Logger.log(`   ⚠️ Set DRIVE_FOLDER_ID to: ${folder.getId()}`);
  return folder;
}

/**
 * サブフォルダを取得または作成
 */
function getOrCreateSubFolder(parent, name) {
  const folders = parent.getFoldersByName(name);
  if (folders.hasNext()) {
    return folders.next();
  }
  return parent.createFolder(name);
}

/**
 * 収集ログを保存
 */
function saveCollectionLog(logEntry) {
  const rootFolder = getOrCreateRootFolder();
  const logFolder = getOrCreateSubFolder(rootFolder, '_logs');
  const logFileName = 'collection_log.json';
  
  let logs = [];
  const existingFiles = logFolder.getFilesByName(logFileName);
  if (existingFiles.hasNext()) {
    const file = existingFiles.next();
    try {
      logs = JSON.parse(file.getBlob().getDataAsString());
    } catch (e) {
      logs = [];
    }
    logs.push(logEntry);
    // 直近30日分だけ保持
    if (logs.length > 30) logs = logs.slice(-30);
    file.setContent(JSON.stringify(logs, null, 2));
  } else {
    logs.push(logEntry);
    logFolder.createFile(logFileName, JSON.stringify(logs, null, 2), MimeType.PLAIN_TEXT);
  }
}


// ===== ユーティリティ関数 =====

/**
 * 収集対象の開始日を計算
 */
function getCutoffDate() {
  const now = new Date();
  now.setDate(now.getDate() - CONFIG.DAYS_LOOKBACK);
  now.setHours(0, 0, 0, 0);
  return now;
}

/**
 * タイトル・内容からジャンルを自動分類
 */
function classifyGenre(text) {
  const lower = text.toLowerCase();
  
  // 開発系
  if (/flutter|swift|kotlin|android|ios|react native|mobile app|github copilot|cursor|code|coding|programming|api|sdk|developer/i.test(lower)) {
    return 'dev';
  }
  
  // マーケティング系
  if (/marketing|automation|line|chatbot|crm|email|campaign|funnel|conversion|seo|content marketing|affiliate|sales/i.test(lower)) {
    return 'marketing';
  }
  
  // クリエイティブ系
  if (/suno|music|audio|video|image|art|design|creative|midjourney|dall-e|stable diffusion|comfyui|runway|pika|kling/i.test(lower)) {
    return 'creative';
  }
  
  // デフォルト: AIツール全般
  return 'tools';
}

/**
 * アイテムの重複を除去（URLベース）
 */
function deduplicateItems(items) {
  const seen = new Set();
  return items.filter(item => {
    // URLで重複判定
    const key = normalizeUrl(item.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * URL正規化（クエリパラメータ除去など）
 */
function normalizeUrl(url) {
  if (!url) return '';
  try {
    // トラッキングパラメータを除去
    return url.split('?')[0].split('#')[0].toLowerCase().replace(/\/+$/, '');
  } catch (e) {
    return url.toLowerCase();
  }
}


// ===== 初期設定ヘルパー =====

/**
 * API キーをスクリプトプロパティに保存
 * ※ 初回セットアップ時に1回だけ実行
 * ※ 実行前に下記の値を書き換えてください
 */
function setApiKeys() {
  const props = PropertiesService.getScriptProperties();
  
  // ↓↓↓ ここを書き換えてから実行 ↓↓↓
  props.setProperty('CLAUDE_API_KEY', '');    // 設定済み - キー削除済み
  props.setProperty('YOUTUBE_API_KEY', '');   // 設定済み - キー削除済み
  props.setProperty('GEMINI_API_KEY', '');    // ← Google AI Studio で取得したキー
  props.setProperty('DRIVE_FOLDER_ID', '');   // 空でもOK（自動作成される）
  // ↑↑↑ 書き換え後に実行 ↑↑↑
  
  Logger.log('✅ API keys saved to script properties');
  Logger.log('⚠️ セキュリティのため、保存後はこの関数内のキーを消してください');
}

/**
 * 設定確認
 */
function checkConfig() {
  Logger.log('=== Configuration Check ===');
  Logger.log(`Claude API Key: ${CONFIG.CLAUDE_API_KEY ? '✅ Set' : '❌ Missing'}`);
  Logger.log(`Gemini API Key: ${CONFIG.GEMINI_API_KEY ? '✅ Set' : '❌ Missing'}`);
  Logger.log(`YouTube API Key: ${CONFIG.YOUTUBE_API_KEY ? '✅ Set' : '❌ Missing'}`);
  Logger.log(`Drive Folder ID: ${CONFIG.DRIVE_FOLDER_ID || '(auto-create)'}`);
  Logger.log(`YouTube Channels: ${YOUTUBE_CHANNELS.length}`);
  Logger.log(`Search Queries: ${YOUTUBE_SEARCH_QUERIES.length}`);
  Logger.log(`RSS Feeds: ${RSS_FEEDS.length}`);
  Logger.log(`Reddit Subs: ${REDDIT_SUBREDDITS.length}`);
  Logger.log(`Max items/source: ${CONFIG.MAX_ITEMS_PER_SOURCE}`);
  Logger.log(`Lookback days: ${CONFIG.DAYS_LOOKBACK}`);
}
