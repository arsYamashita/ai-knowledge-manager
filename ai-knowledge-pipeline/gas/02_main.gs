/**
 * 02_main.gs — メインオーケストレーター
 * 毎朝7時の自動実行トリガーとメインフローを管理
 */

/**
 * 毎朝7時(JST)に runDailyCollection を実行するトリガーを設定
 * 既存の同名トリガーは削除してから再作成
 */
function setupDailyTrigger() {
  // 既存トリガーの重複削除
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'runDailyCollection') {
      ScriptApp.deleteTrigger(triggers[i]);
      Logger.log('既存のトリガーを削除しました');
    }
  }

  // 新しいトリガーを設定（毎朝7時JST）
  ScriptApp.newTrigger('runDailyCollection')
    .timeBased()
    .atHour(7)
    .everyDays(1)
    .inTimezone('Asia/Tokyo')
    .create();

  Logger.log('毎朝7時(JST)のトリガーを設定しました');
}

/**
 * メインフロー: 全ソースから収集 → 要約 → 保存
 */
function runDailyCollection() {
  var startTime = new Date();
  Logger.log('=== AI Knowledge Pipeline 開始: ' + startTime.toISOString() + ' ===');

  var logEntry = {
    date: Utilities.formatDate(startTime, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'),
    sources: {},
    summarized: 0,
    skipped: 0,
    errors: []
  };

  try {
    // Step 1: 各ソースから収集
    Logger.log('--- YouTube収集開始 ---');
    var youtubeItems = [];
    try {
      youtubeItems = collectYouTube();
      logEntry.sources.youtube = youtubeItems.length;
      Logger.log('YouTube: ' + youtubeItems.length + '件取得');
    } catch (e) {
      Logger.log('YouTube収集エラー: ' + e.message);
      logEntry.errors.push('YouTube: ' + e.message);
    }

    Logger.log('--- RSS収集開始 ---');
    var rssItems = [];
    try {
      rssItems = collectRSS();
      logEntry.sources.rss = rssItems.length;
      Logger.log('RSS: ' + rssItems.length + '件取得');
    } catch (e) {
      Logger.log('RSS収集エラー: ' + e.message);
      logEntry.errors.push('RSS: ' + e.message);
    }

    Logger.log('--- Reddit収集開始 ---');
    var redditItems = [];
    try {
      redditItems = collectReddit();
      logEntry.sources.reddit = redditItems.length;
      Logger.log('Reddit: ' + redditItems.length + '件取得');
    } catch (e) {
      Logger.log('Reddit収集エラー: ' + e.message);
      logEntry.errors.push('Reddit: ' + e.message);
    }

    Logger.log('--- Hacker News収集開始 ---');
    var hnItems = [];
    try {
      hnItems = collectHackerNews();
      logEntry.sources.hn = hnItems.length;
      Logger.log('HN: ' + hnItems.length + '件取得');
    } catch (e) {
      Logger.log('HN収集エラー: ' + e.message);
      logEntry.errors.push('HN: ' + e.message);
    }

    // Step 2: 全アイテムを統合
    var allItems = youtubeItems.concat(rssItems, redditItems, hnItems);
    Logger.log('統合前: ' + allItems.length + '件');

    // Step 3: 重複除去
    allItems = deduplicateItems(allItems);
    Logger.log('重複除去後: ' + allItems.length + '件');

    // Step 4: Claude APIで要約+フィルタ
    Logger.log('--- Claude要約開始 ---');
    var summaries = [];
    for (var i = 0; i < allItems.length; i++) {
      try {
        var summary = summarizeWithClaude(allItems[i]);
        if (summary === 'SKIP') {
          logEntry.skipped++;
          Logger.log('SKIP: ' + allItems[i].title);
        } else {
          summaries.push({
            title: allItems[i].title,
            url: allItems[i].url,
            source: allItems[i].source,
            genre: allItems[i].genre,
            summary: summary
          });
          logEntry.summarized++;
          Logger.log('要約完了: ' + allItems[i].title);
        }
      } catch (e) {
        Logger.log('要約エラー (' + allItems[i].title + '): ' + e.message);
        logEntry.errors.push('要約: ' + allItems[i].title + ' - ' + e.message);
      }

      // レート制限対策
      if (i < allItems.length - 1) {
        Utilities.sleep(1000);
      }
    }

    // Step 5: ジャンル別にGoogle Driveに保存
    Logger.log('--- Drive保存開始 ---');
    if (summaries.length > 0) {
      saveToDrive(summaries);
      Logger.log('Drive保存完了: ' + summaries.length + '件');
    } else {
      Logger.log('保存対象なし');
    }

    // Step 6: ログ記録
    var endTime = new Date();
    logEntry.duration_seconds = Math.round((endTime - startTime) / 1000);
    saveCollectionLog(logEntry);

    Logger.log('=== 完了 (' + logEntry.duration_seconds + '秒) ===');
    Logger.log('要約: ' + logEntry.summarized + '件, スキップ: ' + logEntry.skipped + '件, エラー: ' + logEntry.errors.length + '件');

  } catch (e) {
    Logger.log('致命的エラー: ' + e.message);
    logEntry.errors.push('Fatal: ' + e.message);
    saveCollectionLog(logEntry);
  }
}

// === テスト用関数 ===

function testYouTubeOnly() {
  Logger.log('=== YouTube テスト ===');
  var items = collectYouTube();
  Logger.log('取得件数: ' + items.length);
  items.forEach(function(item) {
    Logger.log('- ' + item.title + ' (' + item.url + ')');
  });
}

function testRSSOnly() {
  Logger.log('=== RSS テスト ===');
  var items = collectRSS();
  Logger.log('取得件数: ' + items.length);
  items.forEach(function(item) {
    Logger.log('- ' + item.title + ' (' + item.source + ')');
  });
}

function testSummarizeOne() {
  Logger.log('=== 要約テスト ===');
  var testItem = {
    title: 'テスト記事',
    content: 'Claude Codeを使ってFlutterアプリを作る方法。Step 1: claude codeをインストール。Step 2: プロジェクトを作成。Step 3: UIを指示して生成。',
    url: 'https://example.com/test',
    source: 'test',
    genre: 'dev'
  };
  var result = summarizeWithClaude(testItem);
  Logger.log('結果:\n' + result);
}
