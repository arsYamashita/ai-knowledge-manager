/**
 * AI Knowledge Pipeline - 設定ファイル
 * 
 * ■ セットアップ手順:
 *   1. https://script.google.com/ で新規プロジェクト作成
 *   2. このファイル群を順番にコピー
 *   3. 下記のAPI_KEYSを設定
 *   4. YouTube Data API v3 を GCP で有効化
 *   5. main.gs の setupDailyTrigger() を1回実行
 */

// ===== API キー設定 =====
const CONFIG = {
  // Claude API（最終キュレーションに使用）
  CLAUDE_API_KEY: PropertiesService.getScriptProperties().getProperty('CLAUDE_API_KEY') || '',
  // モデル ID はここだけに書く (tests/gas_model_id.test.mjs が直書きを検出する)。
  // Sonnet 4 は 2026-06-15 に提供が終わったので Sonnet 4.6 にした。
  CLAUDE_MODEL: 'claude-sonnet-4-6',

  // Gemini API（YouTube動画分析に使用）
  GEMINI_API_KEY: PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '',
  GEMINI_MODEL: 'gemini-2.5-flash',

  // YouTube Data API v3
  YOUTUBE_API_KEY: PropertiesService.getScriptProperties().getProperty('YOUTUBE_API_KEY') || '',
  
  // Google Drive 保存先フォルダID
  // Drive上にフォルダを作成し、URLの末尾のIDをここに設定
  DRIVE_FOLDER_ID: PropertiesService.getScriptProperties().getProperty('DRIVE_FOLDER_ID') || '',
  
  // 収集設定
  MAX_ITEMS_PER_SOURCE: 10,    // 各ソースから1回に取得する最大件数
  DAYS_LOOKBACK: 1,            // 何日前まで遡るか
  
  // 要約の言語
  SUMMARY_LANGUAGE: 'ja',      // ja or en
};

// ===== YouTube チャンネル & 検索キーワード =====
const YOUTUBE_CHANNELS = [
  // AI ツール全般
  { name: 'AI Explained', channelId: 'UCNJ1Ymd5yFuUPtn21xtRbbw' },
  { name: 'Matt Wolfe', channelId: 'UCJMQiMZ1VzSd4m0GbIo82Xw' },
  { name: 'All About AI', channelId: 'UCUyeluBRhGPCW4rPe_UvBZQ' },
  { name: 'David Ondrej', channelId: 'UCwpEHxPm0pCl2paFkVnACYg' },
  // 日本語 AI チャンネル
  { name: 'マナブ', channelId: 'UCb9h8EpBlGHv9Z896fu4yeQ' },
];

const YOUTUBE_SEARCH_QUERIES = [
  // AI ツール活用
  'Claude Code tutorial 2026',
  'Cursor AI workflow 2026',
  'AI coding assistant tips',
  // AI × 開発
  'AI Flutter development',
  'AI mobile app development',
  'GitHub Copilot workflow',
  // AI × マーケティング
  'AI marketing automation',
  'LINE chatbot AI',
  'AI content creation workflow',
  // AI × クリエイティブ
  'Suno AI music tutorial',
  'AI music production workflow',
  'AI video generation tutorial',
];

// ===== RSS フィード =====
const RSS_FEEDS = [
  // 公式ブログ・Changelog
  { name: 'Anthropic Blog', url: 'https://raw.githubusercontent.com/taobojlen/anthropic-rss-feed/main/anthropic_news_rss.xml', genre: 'tools' },
  { name: 'OpenAI Blog', url: 'https://openai.com/news/rss.xml', genre: 'tools' },
  { name: 'Google AI Blog', url: 'https://blog.google/technology/ai/rss/', genre: 'tools' },
  { name: 'Hugging Face Blog', url: 'https://huggingface.co/blog/feed.xml', genre: 'tools' },
  // 実践系ニュースレター・メディア
  { name: 'The Batch (Andrew Ng)', url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_the_batch.xml', genre: 'tools' },
  { name: 'Simon Willison', url: 'https://simonwillison.net/atom/everything/', genre: 'tools' },
  { name: 'Hacker News (AI)', url: 'https://hnrss.org/newest?q=AI+tools+OR+Claude+OR+ChatGPT+OR+Cursor&points=50', genre: 'tools' },
];

// ===== Reddit サブレディット =====
const REDDIT_SUBREDDITS = [
  { name: 'r/ClaudeAI', sub: 'ClaudeAI', genre: 'tools', sort: 'hot' },
  { name: 'r/ChatGPT', sub: 'ChatGPT', genre: 'tools', sort: 'hot' },
  { name: 'r/LocalLLaMA', sub: 'LocalLLaMA', genre: 'tools', sort: 'hot' },
  { name: 'r/StableDiffusion', sub: 'StableDiffusion', genre: 'creative', sort: 'hot' },
  { name: 'r/FlutterDev', sub: 'FlutterDev', genre: 'dev', sort: 'new' },
  { name: 'r/SunoAI', sub: 'SunoAI', genre: 'creative', sort: 'hot' },
];

// ===== ジャンル定義 =====
const GENRES = {
  tools:     'AI-Tools-General',
  dev:       'AI-x-AppDev',
  marketing: 'AI-x-Marketing',
  creative:  'AI-x-Creative',
};

// ===== Claude 要約プロンプト =====
const SUMMARIZE_PROMPT = `あなたはAIツール活用の専門キュレーターです。
以下のコンテンツを分析し、「今すぐ実践で使える情報」だけを抽出してください。

## 判定基準
- ✅ 採用: 具体的なツールの使い方、ワークフロー、プロンプト例、設定手順、組み合わせ事例
- ❌ 除外: 将来の予測、ニュース速報のみ、抽象的な議論、宣伝・PR記事

## 出力フォーマット（Markdown）
該当する実践情報がある場合のみ出力。なければ "SKIP" とだけ返してください。

\`\`\`markdown
## [ツール名] × [用途] - [タイトル]
- 日付: {date}
- ソース: {source}
- URL: {url}
- ジャンル: {genre}

### 何ができるか
（3-5行の実践的サマリ。「〇〇を使って△△ができる」の形式で）

### 具体的な手順・設定
（ステップ、コマンド、プロンプト例など。再現可能な粒度で）

### 組み合わせ可能なツール
（このツール/手法と組み合わせると効果的なもの）
\`\`\`

## コンテンツ:
{content}
`;
