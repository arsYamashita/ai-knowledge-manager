# AI Knowledge Pipeline セットアップ指示書（Claude Code用）

## 概要

AIツールの実践的な活用情報を自動収集し、NotebookLMに蓄積するパイプラインをセットアップしてください。

## アーキテクチャ

```
収集ソース（YouTube / RSS / Reddit / HN）
    ↓ GAS（Google Apps Script）毎朝7時自動実行
字幕取得 + 記事本文取得
    ↓
Claude API で要約・フィルタ（「今すぐ使える実践情報」のみ抽出）
    ↓
ジャンル別に Google Drive へ Markdown 保存
├── AI-Tools-General/     （AIツール全般のハウツー）
├── AI-x-AppDev/          （AI×アプリ開発: Flutter, Swift等）
├── AI-x-Marketing/       （AI×マーケティング・自動化: Aria, LINE関連）
└── AI-x-Creative/        （AI×クリエイティブ: Suno, 動画生成等）
    ↓ Python スクリプト（手動 or cron）
NotebookLM のジャンル別ノートブックへ投入
```

## タスク一覧

以下の順番で実行してください。

---

### Task 1: プロジェクトディレクトリの作成

作業ディレクトリに `ai-knowledge-pipeline/` を作成し、以下の構造にしてください:

```
ai-knowledge-pipeline/
├── README.md
├── gas/
│   ├── 01_config.gs
│   ├── 02_main.gs
│   ├── 03_youtube.gs
│   ├── 04_rss.gs
│   ├── 05_reddit_hn.gs
│   ├── 06_summarizer.gs
│   └── 07_storage_utils.gs
└── python/
    └── notebooklm_uploader.py
```

---

### Task 2: GAS ファイルの作成

#### 01_config.gs — 設定ファイル

以下を含む設定ファイルを作成:

- **APIキー管理**: `PropertiesService.getScriptProperties()` で安全に管理
  - `CLAUDE_API_KEY` — Claude API キー
  - `YOUTUBE_API_KEY` — YouTube Data API v3 キー
  - `DRIVE_FOLDER_ID` — Google Drive 保存先フォルダID（空なら自動作成）
- **収集設定**: `MAX_ITEMS_PER_SOURCE: 10`, `DAYS_LOOKBACK: 1`
- **YouTubeチャンネルリスト** (`YOUTUBE_CHANNELS`):
  - AI Explained (UCNJ1Ymd5yFuUPtn21xtRbbw)
  - Matt Wolfe (UCJMQiMZ1VzSd4m0GbIo82Xw)
  - All About AI (UCUyeluBRhGPCW4rPe_UvBZQ)
  - David Ondrej (UCwpEHxPm0pCl2paFkVnACYg)
  - マナブ (UCb9h8EpBlGHv9Z896fu4yeQ)
- **YouTube検索キーワード** (`YOUTUBE_SEARCH_QUERIES`):
  - AI ツール活用系: 'Claude Code tutorial 2026', 'Cursor AI workflow 2026', 'AI coding assistant tips'
  - AI × 開発系: 'AI Flutter development', 'AI mobile app development', 'GitHub Copilot workflow'
  - AI × マーケ系: 'AI marketing automation', 'LINE chatbot AI', 'AI content creation workflow'
  - AI × クリエイティブ系: 'Suno AI music tutorial', 'AI music production workflow', 'AI video generation tutorial'
- **RSSフィード** (`RSS_FEEDS`):
  - Anthropic Blog: https://www.anthropic.com/rss.xml (genre: tools)
  - OpenAI Blog: https://openai.com/blog/rss.xml (genre: tools)
  - Google AI Blog: https://blog.google/technology/ai/rss/ (genre: tools)
  - Hugging Face Blog: https://huggingface.co/blog/feed.xml (genre: tools)
  - The Batch: https://www.deeplearning.ai/the-batch/feed/ (genre: tools)
  - HN AI filtered: https://hnrss.org/newest?q=AI+tools+OR+Claude+OR+ChatGPT+OR+Cursor&points=50 (genre: tools)
- **Redditサブレディット** (`REDDIT_SUBREDDITS`):
  - r/ClaudeAI (genre: tools, sort: hot)
  - r/ChatGPT (genre: tools, sort: hot)
  - r/LocalLLaMA (genre: tools, sort: hot)
  - r/StableDiffusion (genre: creative, sort: hot)
  - r/FlutterDev (genre: dev, sort: new)
  - r/SunoAI (genre: creative, sort: hot)
- **ジャンル定義** (`GENRES`): tools→'AI-Tools-General', dev→'AI-x-AppDev', marketing→'AI-x-Marketing', creative→'AI-x-Creative'
- **Claude 要約プロンプト** (`SUMMARIZE_PROMPT`):
  - 役割: AIツール活用の専門キュレーター
  - 採用基準: 具体的なツールの使い方、ワークフロー、プロンプト例、設定手順、組み合わせ事例
  - 除外基準: 将来の予測、ニュース速報のみ、抽象的な議論、宣伝PR
  - 出力フォーマット: `## [ツール名] × [用途] - [タイトル]` のMarkdown。何ができるか / 具体的な手順 / 組み合わせ可能なツール の3セクション
  - 実践情報がなければ "SKIP" と返す

#### 02_main.gs — メインオーケストレーター

- `setupDailyTrigger()`: 毎朝7時(JST)に `runDailyCollection` を実行するトリガーを設定。既存トリガーの重複削除も行う
- `runDailyCollection()`: メインフロー
  1. YouTube収集 (`collectYouTube()`)
  2. RSS収集 (`collectRSS()`)
  3. Reddit収集 (`collectReddit()`)
  4. HN収集 (`collectHackerNews()`)
  5. 重複除去 (`deduplicateItems()` — URLベース)
  6. Claude APIで要約+フィルタ（"SKIP"は除外、1件ごとに `Utilities.sleep(1000)`）
  7. ジャンル別にGoogle Driveに保存
  8. ログ記録
- テスト用関数: `testYouTubeOnly()`, `testRSSOnly()`, `testSummarizeOne()`

#### 03_youtube.gs — YouTube 収集

- `collectYouTube()`: チャンネルの最新動画 + キーワード検索を実行
- `getChannelVideos(channelId, afterDate)`: YouTube Data API v3 の search endpoint でチャンネルの最新動画を取得
- `searchYouTube(query, afterDate)`: キーワード検索。relevance順、maxResults=5
- `getYouTubeTranscript(videoId)`: 
  - 動画ページHTMLから `"captionTracks"` JSONを正規表現で抽出
  - 日本語字幕優先 → 英語 → 最初のトラック
  - baseUrlから字幕XMLを取得し、XmlService.parseでテキスト抽出
  - HTMLエンティティをデコード
  - 15000文字を超える場合はtruncate
  - 失敗時はnullを返す（descriptionフォールバック）

#### 04_rss.gs — RSSフィード収集

- `collectRSS()`: 全フィードを巡回
- `fetchRSSFeed(feedUrl, feedName, genre, cutoffDate)`: RSS 2.0 と Atom 両対応のパーサー
- `parseRSSEntry(entry, feedName, genre)`: title, url, date, description を抽出。HTMLタグ除去
- `fetchArticleContent(url)`: URLから記事本文を簡易取得。`<article>` → `<main>` → `<body>` の優先順で抽出。script/style/nav/footer/header を除去。10000文字上限

#### 05_reddit_hn.gs — Reddit + Hacker News 収集

- **Reddit**: 公開JSON API（APIキー不要）。`https://www.reddit.com/r/{sub}/{sort}.json`
  - `collectReddit()`: 各サブレディットを巡回（2秒間隔）
  - `fetchRedditPosts()`: stickied除外、score<5除外、日付フィルタ
- **Hacker News**: Algolia API（完全無料・キー不要）
  - `collectHackerNews()`: 複数クエリで検索（'Claude AI', 'ChatGPT tools', 'AI coding', 'AI workflow', 'LLM practical', 'Suno AI', 'Cursor IDE'）
  - `searchHackerNews()`: points>10でフィルタ、リンク先記事本文も取得
  - スコア順ソートして上位を返す

#### 06_summarizer.gs — Claude API 要約

- `summarizeWithClaude(item)`:
  - Anthropic Messages API (`https://api.anthropic.com/v1/messages`) を使用
  - モデル: Sonnet 4.6。ID は `01_config.gs` の `CONFIG` にだけ書く
  - ヘッダー: `x-api-key`, `anthropic-version: 2023-06-01`
  - 429エラー時は30秒待ってリトライ（1回のみ）
  - レスポンスの `content[].text` を結合して返す
  - "SKIP" で始まる場合は 'SKIP' を返す

#### 07_storage_utils.gs — Drive保存 + ユーティリティ

- `saveToDrive(summaries)`: ジャンル別にフォルダ作成、日付名のMarkdownファイルとして保存。既存ファイルがあれば追記
- `getOrCreateRootFolder()`: 'AI-Knowledge-Pipeline' フォルダを取得or作成
- `saveCollectionLog(logEntry)`: `_logs/collection_log.json` にログ追記（直近30日保持）
- `getCutoffDate()`: DAYS_LOOKBACK日前の0時
- `classifyGenre(text)`: 正規表現でキーワードマッチしてジャンル自動判定
- `deduplicateItems(items)`: URLベース重複除去
- `setApiKeys()`: スクリプトプロパティにAPIキーを保存する初期設定関数。実行後はキー文字列をコード上から消すよう注意書きを入れる
- `checkConfig()`: 全設定値の確認ログ出力

---

### Task 3: Python NotebookLMアップローダーの作成

`python/notebooklm_uploader.py` を作成:

- **依存**: `notebooklm-py`, `google-api-python-client`, `google-auth-oauthlib`
- **引数**:
  - `--date YYYY-MM-DD`: 特定日のみアップロード
  - `--dry-run`: 実際にはアップロードしない
  - `--setup-drive`: Google Drive API初回認証
- **フロー**:
  1. Google Drive APIでパイプラインフォルダを検索
  2. ジャンル別サブフォルダを巡回
  3. NotebookLMに接続、ジャンル別ノートブックを取得or作成
  4. 各Markdownファイルを `---` で分割し、個別ソースとしてアップロード
  5. アップロード済みファイルIDを `~/.ai-knowledge-pipeline/uploaded.json` に記録（重複防止）
  6. NotebookLMの50ソース上限に近づいたら古いソースを統合アーカイブ
- **ノートブック名マッピング**:
  - AI-Tools-General → "AI Knowledge: ツール全般"
  - AI-x-AppDev → "AI Knowledge: アプリ開発"
  - AI-x-Marketing → "AI Knowledge: マーケティング"
  - AI-x-Creative → "AI Knowledge: クリエイティブ"

---

### Task 4: README.md の作成

以下を含む日本語のREADME:

- アーキテクチャ図（上記のASCII図）
- セットアップ手順（Step 1〜7: APIキー準備 → GAS作成 → YouTube API有効化 → 権限承認 → テスト実行 → 自動トリガー設定 → NotebookLMアップローダー）
- カスタマイズ方法（チャンネル追加、キーワード追加、RSSフィード追加、Reddit追加）
- コスト見積もり（Claude API月$5-15、その他無料）
- トラブルシューティング（GAS実行時間制限、字幕取得失敗、NotebookLMソース上限、Claude APIレート制限）

---

## 重要な設計方針

1. **GASの6分実行制限に注意**: 各APIコール間に適切なsleepを入れ、MAX_ITEMS_PER_SOURCEで収集量を制御
2. **APIキーのセキュリティ**: `PropertiesService.getScriptProperties()` で管理。コード上にハードコードしない
3. **YouTube字幕取得**: `youtube-transcript-api` はGASでは使えないので、動画ページHTMLからcaptionTracks JSONを正規表現で抽出し、baseUrlから字幕XMLを取得する方式
4. **Reddit/HNはAPIキー不要**: 公開JSONエンドポイントとAlgolia APIを使用
5. **Claude要約の判定**: 実践情報がないコンテンツは "SKIP" で除外し、NotebookLMの容量を節約
6. **NotebookLMの50ソース上限対策**: ジャンル別にノートブックを分割（4つ）+ 上限接近時の自動アーカイブ
