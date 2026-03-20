/**
 * AI Knowledge Pipeline - メインオーケストレーター
 */

// ===== トリガー設定 =====

/**
 * 毎日朝7時に自動実行するトリガーを設定
 * ※ 初回のみ手動で1回実行してください
 */
function setupDailyTrigger() {
  // 既存トリガーを削除
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'runDailyCollection') {
      ScriptApp.deleteTrigger(t);
    }
  });
  
  ScriptApp.newTrigger('runDailyCollection')
    .timeBased()
    .everyDays(1)
    .atHour(7)
    .nearMinute(0)
    .inTimezone('Asia/Tokyo')
    .create();
  
  Logger.log('✅ Daily trigger set for 7:00 AM JST');
}

// ===== メイン実行 =====

/**
 * 日次収集のメインエントリーポイント
 */
function runDailyCollection() {
  const startTime = new Date();
  Logger.log(`🚀 Daily collection started at ${startTime.toISOString()}`);
  
  const allItems = [];
  
  // 1. YouTube収集
  try {
    const ytItems = collectYouTube();
    allItems.push(...ytItems);
    Logger.log(`📺 YouTube: ${ytItems.length} items collected`);
  } catch (e) {
    Logger.log(`❌ YouTube error: ${e.message}`);
  }
  
  // 2. RSS収集
  try {
    const rssItems = collectRSS();
    allItems.push(...rssItems);
    Logger.log(`📡 RSS: ${rssItems.length} items collected`);
  } catch (e) {
    Logger.log(`❌ RSS error: ${e.message}`);
  }
  
  // 3. Reddit収集
  try {
    const redditItems = collectReddit();
    allItems.push(...redditItems);
    Logger.log(`💬 Reddit: ${redditItems.length} items collected`);
  } catch (e) {
    Logger.log(`❌ Reddit error: ${e.message}`);
  }
  
  // 4. Hacker News収集
  try {
    const hnItems = collectHackerNews();
    allItems.push(...hnItems);
    Logger.log(`🔶 HN: ${hnItems.length} items collected`);
  } catch (e) {
    Logger.log(`❌ HN error: ${e.message}`);
  }
  
  Logger.log(`📦 Total collected: ${allItems.length} items`);
  
  // 5. 重複除去
  const uniqueItems = deduplicateItems(allItems);
  Logger.log(`🔄 After dedup: ${uniqueItems.length} items`);
  
  // 6. Claude APIで要約＋フィルタ
  const summaries = [];
  for (const item of uniqueItems) {
    try {
      const summary = summarizeWithClaude(item);
      if (summary !== 'SKIP') {
        summaries.push({
          ...item,
          summary: summary,
        });
      }
      // Rate limit 対策
      Utilities.sleep(1000);
    } catch (e) {
      Logger.log(`⚠️ Summarize error for "${item.title}": ${e.message}`);
    }
  }
  
  Logger.log(`📝 Summaries generated: ${summaries.length} items (${uniqueItems.length - summaries.length} skipped)`);
  
  // 7. ジャンル別にGoogle Driveに保存
  const saved = saveToDrive(summaries);
  
  // 8. ログ記録
  const endTime = new Date();
  const duration = (endTime - startTime) / 1000;
  const logEntry = {
    date: startTime.toISOString(),
    collected: allItems.length,
    afterDedup: uniqueItems.length,
    summarized: summaries.length,
    saved: saved,
    durationSec: duration,
  };
  
  saveCollectionLog(logEntry);
  Logger.log(`✅ Done in ${duration}s. Saved ${saved} items to Drive.`);
}

/**
 * 手動テスト用 — YouTube のみ実行
 */
function testYouTubeOnly() {
  const items = collectYouTube();
  Logger.log(`Collected ${items.length} items`);
  items.slice(0, 3).forEach(item => {
    Logger.log(`  - ${item.title} (${item.url})`);
    Logger.log(`    Transcript: ${(item.content || '').substring(0, 200)}...`);
  });
}

/**
 * 手動テスト用 — RSS のみ実行
 */
function testRSSOnly() {
  const items = collectRSS();
  Logger.log(`Collected ${items.length} items`);
  items.forEach(item => {
    Logger.log(`  - ${item.title} (${item.source})`);
  });
}

/**
 * 手動テスト用 — 1件だけ要約テスト
 */
function testSummarizeOne() {
  const testItem = {
    title: 'Test: Claude Code tips',
    url: 'https://example.com',
    source: 'test',
    genre: 'tools',
    date: new Date().toISOString(),
    content: 'Claude Code lets you run commands directly from the terminal. You can use /edit to modify files, /run to execute scripts, and chain commands together for complex workflows. Combine with Cursor for the best coding experience.',
  };
  
  const result = summarizeWithClaude(testItem);
  Logger.log(result);
}
