/**
 * 01_config.gs — 設定ファイル
 * APIキー、収集ソース、ジャンル定義、Claudeプロンプトなどの設定を管理
 */

// === APIキー管理 ===
function getApiKey(keyName) {
  return PropertiesService.getScriptProperties().getProperty(keyName);
}

// === 収集設定 ===
var CONFIG = {
  // モデル ID はここだけに書く (tests/gas_model_id.test.mjs が直書きを検出する)。
  // Sonnet 4 は 2026-06-15 に提供が終わったので Sonnet 4.6 にした。
  CLAUDE_MODEL: 'claude-sonnet-4-6',
  MAX_ITEMS_PER_SOURCE: 10,
  DAYS_LOOKBACK: 1
};

// === YouTubeチャンネルリスト ===
var YOUTUBE_CHANNELS = [
  { name: 'AI Explained', id: 'UCNJ1Ymd5yFuUPtn21xtRbbw' },
  { name: 'Matt Wolfe', id: 'UCJMQiMZ1VzSd4m0GbIo82Xw' },
  { name: 'All About AI', id: 'UCUyeluBRhGPCW4rPe_UvBZQ' },
  { name: 'David Ondrej', id: 'UCwpEHxPm0pCl2paFkVnACYg' },
  { name: 'マナブ', id: 'UCb9h8EpBlGHv9Z896fu4yeQ' }
];

// === YouTube検索キーワード ===
var YOUTUBE_SEARCH_QUERIES = [
  // AI ツール活用系
  'Claude Code tutorial 2026',
  'Cursor AI workflow 2026',
  'AI coding assistant tips',
  // AI × 開発系
  'AI Flutter development',
  'AI mobile app development',
  'GitHub Copilot workflow',
  // AI × マーケ系
  'AI marketing automation',
  'LINE chatbot AI',
  'AI content creation workflow',
  // AI × クリエイティブ系
  'Suno AI music tutorial',
  'AI music production workflow',
  'AI video generation tutorial'
];

// === RSSフィード ===
var RSS_FEEDS = [
  { name: 'Anthropic Blog', url: 'https://www.anthropic.com/rss.xml', genre: 'tools' },
  { name: 'OpenAI Blog', url: 'https://openai.com/blog/rss.xml', genre: 'tools' },
  { name: 'Google AI Blog', url: 'https://blog.google/technology/ai/rss/', genre: 'tools' },
  { name: 'Hugging Face Blog', url: 'https://huggingface.co/blog/feed.xml', genre: 'tools' },
  { name: 'The Batch', url: 'https://www.deeplearning.ai/the-batch/feed/', genre: 'tools' },
  { name: 'HN AI Filtered', url: 'https://hnrss.org/newest?q=AI+tools+OR+Claude+OR+ChatGPT+OR+Cursor&points=50', genre: 'tools' }
];

// === Redditサブレディット ===
var REDDIT_SUBREDDITS = [
  { name: 'ClaudeAI', genre: 'tools', sort: 'hot' },
  { name: 'ChatGPT', genre: 'tools', sort: 'hot' },
  { name: 'LocalLLaMA', genre: 'tools', sort: 'hot' },
  { name: 'StableDiffusion', genre: 'creative', sort: 'hot' },
  { name: 'FlutterDev', genre: 'dev', sort: 'new' },
  { name: 'SunoAI', genre: 'creative', sort: 'hot' }
];

// === ジャンル定義 ===
var GENRES = {
  tools: 'AI-Tools-General',
  dev: 'AI-x-AppDev',
  marketing: 'AI-x-Marketing',
  creative: 'AI-x-Creative'
};

// === Claude 要約プロンプト ===
var SUMMARIZE_PROMPT = [
  'あなたはAIツール活用の専門キュレーターです。',
  '以下のコンテンツを分析し、「今すぐ使える実践的な情報」のみを抽出・要約してください。',
  '',
  '【採用基準】',
  '- 具体的なツールの使い方',
  '- 実践的なワークフロー',
  '- コピペで使えるプロンプト例',
  '- 具体的な設定手順',
  '- ツールの組み合わせ事例',
  '',
  '【除外基準】',
  '- 将来の予測のみ',
  '- ニュース速報のみで実践情報なし',
  '- 抽象的な議論のみ',
  '- 宣伝・PRのみ',
  '',
  '【出力フォーマット】',
  '実践情報がある場合は以下の形式で出力:',
  '',
  '## [ツール名] × [用途] - [タイトル]',
  '',
  '### 何ができるか',
  '（1-2文で簡潔に）',
  '',
  '### 具体的な手順',
  '1. ...',
  '2. ...',
  '',
  '### 組み合わせ可能なツール',
  '- ...',
  '',
  '---',
  '',
  '実践的な情報が含まれていない場合は、"SKIP" とだけ返してください。'
].join('\n');
