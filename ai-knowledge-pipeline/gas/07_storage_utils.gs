/**
 * 07_storage_utils.gs — Drive保存 + ユーティリティ
 * ジャンル別Google Drive保存、ログ管理、ヘルパー関数
 */

/**
 * ジャンル別にGoogle Driveへ保存
 * @param {Array} summaries - 要約済みアイテムの配列
 */
function saveToDrive(summaries) {
  var rootFolder = getOrCreateRootFolder();
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');

  // ジャンル別にグループ化
  var byGenre = {};
  for (var i = 0; i < summaries.length; i++) {
    var genreKey = summaries[i].genre || 'tools';
    var folderName = GENRES[genreKey] || GENRES.tools;
    if (!byGenre[folderName]) {
      byGenre[folderName] = [];
    }
    byGenre[folderName].push(summaries[i]);
  }

  // ジャンルごとにフォルダ作成・ファイル保存
  for (var genre in byGenre) {
    var genreFolder = getOrCreateSubFolder(rootFolder, genre);
    var fileName = today + '.md';

    // Markdownコンテンツ生成
    var content = '# ' + genre + ' - ' + today + '\n\n';
    var genreItems = byGenre[genre];
    for (var j = 0; j < genreItems.length; j++) {
      content += genreItems[j].summary + '\n\n';
      content += '> ソース: [' + genreItems[j].title + '](' + genreItems[j].url + ')\n';
      content += '> 収集元: ' + genreItems[j].source + '\n\n';
      content += '---\n\n';
    }

    // 既存ファイルがあれば追記、なければ新規作成
    var existingFiles = genreFolder.getFilesByName(fileName);
    if (existingFiles.hasNext()) {
      var existingFile = existingFiles.next();
      var existingContent = existingFile.getBlob().getDataAsString();
      existingFile.setContent(existingContent + '\n' + content);
      Logger.log(genre + '/' + fileName + ' に追記');
    } else {
      genreFolder.createFile(fileName, content, MimeType.PLAIN_TEXT);
      Logger.log(genre + '/' + fileName + ' を新規作成');
    }
  }
}

/**
 * ルートフォルダ 'AI-Knowledge-Pipeline' を取得or作成
 */
function getOrCreateRootFolder() {
  var folderId = getApiKey('DRIVE_FOLDER_ID');

  if (folderId) {
    try {
      return DriveApp.getFolderById(folderId);
    } catch (e) {
      Logger.log('指定されたフォルダIDが見つかりません。新規作成します。');
    }
  }

  // 既存フォルダを検索
  var folders = DriveApp.getFoldersByName('AI-Knowledge-Pipeline');
  if (folders.hasNext()) {
    return folders.next();
  }

  // 新規作成
  var newFolder = DriveApp.createFolder('AI-Knowledge-Pipeline');
  Logger.log('AI-Knowledge-Pipeline フォルダを作成しました: ' + newFolder.getId());
  return newFolder;
}

/**
 * サブフォルダを取得or作成
 */
function getOrCreateSubFolder(parentFolder, folderName) {
  var folders = parentFolder.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return parentFolder.createFolder(folderName);
}

/**
 * コレクションログを保存
 * _logs/collection_log.json に追記（直近30日保持）
 */
function saveCollectionLog(logEntry) {
  var rootFolder = getOrCreateRootFolder();
  var logsFolder = getOrCreateSubFolder(rootFolder, '_logs');
  var logFileName = 'collection_log.json';

  var logs = [];
  var existingFiles = logsFolder.getFilesByName(logFileName);
  if (existingFiles.hasNext()) {
    var existingFile = existingFiles.next();
    try {
      logs = JSON.parse(existingFile.getBlob().getDataAsString());
    } catch (e) {
      logs = [];
    }

    // 新しいエントリを追加
    logs.push(logEntry);

    // 直近30日分のみ保持
    var thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    logs = logs.filter(function(entry) {
      return new Date(entry.date) >= thirtyDaysAgo;
    });

    existingFile.setContent(JSON.stringify(logs, null, 2));
  } else {
    logs.push(logEntry);
    logsFolder.createFile(logFileName, JSON.stringify(logs, null, 2), MimeType.PLAIN_TEXT);
  }
}

/**
 * DAYS_LOOKBACK日前の0時を返す
 */
function getCutoffDate() {
  var date = new Date();
  date.setDate(date.getDate() - CONFIG.DAYS_LOOKBACK);
  date.setHours(0, 0, 0, 0);
  return date;
}

/**
 * テキストからジャンルを自動判定
 */
function classifyGenre(text) {
  if (!text) return 'tools';
  text = text.toLowerCase();

  // クリエイティブ系
  if (/suno|music|音楽|video generat|動画生成|stable diffusion|midjourney|image generat|画像生成|creative/.test(text)) {
    return 'creative';
  }

  // 開発系
  if (/flutter|swift|react native|mobile|アプリ開発|github copilot|coding|プログラミング|development|developer/.test(text)) {
    return 'dev';
  }

  // マーケティング系
  if (/marketing|マーケティング|line|chatbot|チャットボット|automation|自動化|content creation|コンテンツ|seo|広告/.test(text)) {
    return 'marketing';
  }

  // デフォルト: ツール全般
  return 'tools';
}

/**
 * URLベースで重複除去
 */
function deduplicateItems(items) {
  var seen = {};
  var unique = [];
  for (var i = 0; i < items.length; i++) {
    var url = items[i].url;
    if (!seen[url]) {
      seen[url] = true;
      unique.push(items[i]);
    }
  }
  return unique;
}

/**
 * スクリプトプロパティにAPIキーを保存する初期設定関数
 * 実行後はキー文字列をこのコード上から消してください！
 */
function setApiKeys() {
  var props = PropertiesService.getScriptProperties();

  // ここに実際のAPIキーを入れて一度だけ実行してください
  // 実行後は必ずキー文字列を空にしてください！
  props.setProperties({
    'CLAUDE_API_KEY': '',      // ← ここにClaude APIキーを入れる
    'YOUTUBE_API_KEY': '',     // ← ここにYouTube Data API v3キーを入れる
    'DRIVE_FOLDER_ID': ''      // ← （オプション）Google DriveフォルダIDを入れる。空なら自動作成
  });

  Logger.log('APIキーを設定しました。コード上のキー文字列を必ず削除してください！');
}

/**
 * 全設定値の確認ログ出力
 */
function checkConfig() {
  var props = PropertiesService.getScriptProperties().getProperties();

  Logger.log('=== 設定チェック ===');
  Logger.log('CLAUDE_API_KEY: ' + (props.CLAUDE_API_KEY ? '設定済み (' + props.CLAUDE_API_KEY.substring(0, 8) + '...)' : '未設定'));
  Logger.log('YOUTUBE_API_KEY: ' + (props.YOUTUBE_API_KEY ? '設定済み (' + props.YOUTUBE_API_KEY.substring(0, 8) + '...)' : '未設定'));
  Logger.log('DRIVE_FOLDER_ID: ' + (props.DRIVE_FOLDER_ID || '未設定（自動作成されます）'));
  Logger.log('');
  Logger.log('YouTubeチャンネル数: ' + YOUTUBE_CHANNELS.length);
  Logger.log('YouTube検索キーワード数: ' + YOUTUBE_SEARCH_QUERIES.length);
  Logger.log('RSSフィード数: ' + RSS_FEEDS.length);
  Logger.log('Redditサブレディット数: ' + REDDIT_SUBREDDITS.length);
  Logger.log('');
  Logger.log('MAX_ITEMS_PER_SOURCE: ' + CONFIG.MAX_ITEMS_PER_SOURCE);
  Logger.log('DAYS_LOOKBACK: ' + CONFIG.DAYS_LOOKBACK);
  Logger.log('ジャンル: ' + Object.keys(GENRES).join(', '));
}
